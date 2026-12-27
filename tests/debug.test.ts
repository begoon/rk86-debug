import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { asm } from "asm8080";
import { createCpu, LAYOUT, Machine, type Layout } from "./machine";

const ROOT = join(import.meta.dir, "..");
const source = readFileSync(join(ROOT, "src/debug.asm"), "utf8");
const file = readFileSync(join(ROOT, "original/DEBUG.PKI"));
const original = new Uint8Array(file.subarray(5, 5 + 0x1300));

function assemble(text: string): Uint8Array {
  const sections = asm(text);
  expect(sections.length).toBe(1);
  return new Uint8Array(sections[0].data);
}

const code = (text: string, origin = 0x1000) =>
  assemble(`  org ${origin}\n${text}\n  end\n`);

const F2 = "\x01";
const F4 = "\x03";
const F5 = "\x04";
const RUBOUT = "\x7f";

/** A debugger with the program at 1000h and PC set to it. */
function debug(program: string, image = original, layout = LAYOUT) {
  const machine = new Machine(image, layout);
  machine.load(0x1000, code(program));
  machine.type("A1000\r");
  return machine;
}

const pc = (machine: Machine) =>
  machine.memory[0x744e] | (machine.memory[0x744f] << 8);

test("source assembles to the original bytes", () => {
  expect(Buffer.from(assemble(source)).equals(Buffer.from(original))).toBe(
    true,
  );
});

// Jumps, calls and returns taken and not taken, RST, PCHL, XTHL, PUSH PSW.
const WORKOUT = `
start:  lxi sp,3000h
        mvi a,0C3h
        sta 8
        lxi h,twice
        shld 9
        lxi h,1234h
        lxi b,0
        mvi e,7
loop:   mov a,e
        rst 1
        push psw
        add l
        daa
        mov l,a
        cc carry
        cnc nocarry
        pop psw
        xthl
        xthl
        rrc
        jc odd
        inr b
        jmp next
odd:    inr c
next:   dcr e
        jnz loop
        lxi d,0
        cpo even
        cpe even
        cm even
        cp even
        push h
        lxi h,done
        pchl
        hlt
done:   pop h
        stc
        hlt
twice:  add a
        rnc
        cmc
        ret
carry:  inx h
        rc
        inx h
        ret
nocarry: dcx h
        rc
        dcx h
        rnz
        inx h
        ret
even:   inx d
        rpe
        inx d
        rpo
        ret`;

test("a program ends as it does on the bare processor", () => {
  const program = code(WORKOUT);
  const memory = new Uint8Array(0x10000);
  memory.set(program, 0x1000);
  const cpu = createCpu(memory);
  cpu.jump(0x1000);
  while (memory[cpu.pc] !== 0x76) cpu.instruction();

  const machine = debug(WORKOUT);
  expect(machine.type("I\r5\rG\r")).toContain("*lOwu{ka: 3");
  const registers = machine.memory.slice(0x7440, 0x744a);
  const word = (at: number) => registers[at] | (registers[at + 1] << 8);
  expect(word(0)).toBe(cpu.hl());
  expect(word(2)).toBe(cpu.bc());
  expect(word(4)).toBe(cpu.de());
  expect(word(6)).toBe(cpu.sp);
  expect(registers[9]).toBe(cpu.a());
  expect(registers[8]).toBe(cpu.store_flags());
  expect(pc(machine)).toBe(cpu.pc + 1);
  // Not a byte of the program is changed, not even for a while.
  expect(machine.memory.slice(0x1000, 0x1000 + program.length)).toEqual(
    program,
  );
});

test("the program is never written to, even with a trap set", () => {
  const machine = debug("  nop\n  nop\n  nop\n  hlt");
  const { memory } = machine;
  const before = memory.slice(0x1000, 0x1004);
  machine.type("O1,1002\r5\r");
  machine.protect = [0x1000, 0x1004];
  expect(machine.type("G\r")).toContain("*lOwu{ka: 4");
  expect(pc(machine)).toBe(0x1002);
  expect(memory.slice(0x1000, 0x1004)).toEqual(before);
});

test("RET leaves its fake address below the stack", () => {
  // The words under SP are used, unlike on the bare processor.
  const machine = debug("  lxi sp,3000h\n  call sub\n  hlt\nsub: ret");
  machine.type("5\rG\r");
  const under = machine.memory.slice(0x2ffc, 0x3000);
  expect(under[2] | (under[3] << 8)).toBe(0x1006);
  expect(under[0] | (under[1] << 8)).toBe(0x6f5f);
});

test("disassembly assembles back to the same bytes", () => {
  const unknown: number[] = [];
  const machine = new Machine(original);
  for (let opcode = 0; opcode < 256; opcode++) {
    machine.load(0x2000, [opcode, 0x12, 0x34, 0]);
    const line = machine.type("Z2000,1\r").trim().split("\n").at(-2)!;
    const text = line.slice(22).trim();
    if (text === "?") {
      unknown.push(opcode);
      continue;
    }
    const operand = text.replace(/\b(12|3412)$/, "0$1h").replace("HLT", "hlt");
    const bytes = [...code(`  ${operand.replace(/ +/g, " ")}`)];
    expect([text, ...bytes]).toEqual([
      text,
      ...[opcode, 0x12, 0x34].slice(0, bytes.length),
    ]);
  }
  expect(unknown).toEqual([
    0x08, 0x10, 0x18, 0x20, 0x28, 0x30, 0x38, 0xcb, 0xd9, 0xdd, 0xed, 0xfd,
  ]);
});

test("F7 = 0 stops at a trap, F7 = 1 goes on: the article has it reversed", () => {
  const program = "  nop\n  nop\n  nop\n  hlt";
  const stop = debug(program);
  stop.type("O1,1001\r5\rG\r");
  expect(pc(stop)).toBe(0x1001);
  const pass = debug(program);
  pass.load(0x1003, code("  jmp 0F86Ch", 0x1003));
  const output = pass.type("O1,1001\r5\r7\rG\r");
  expect(output).toContain("*lOwu{ka: 4");
  expect(output).toEndWith("[MONITOR]");
});

test("the address is checked before the command is shown only with trap 7", () => {
  const program = "  nop\n  nop\n  nop\n  jmp 0F86Ch";
  const count = (traps: string) =>
    debug(program)
      .type(`${traps}5\r7\rG\r`)
      .match(/lOwu\{ka: 4/g)!.length;
  expect(count("O1,1001\r")).toBe(1);
  expect(count("O1,1001\rO7,55\r")).toBe(2);
});

test("G stops at the trap again, J passes it", () => {
  const machine = debug("  nop\n  nop\n  nop\n  hlt");
  machine.type("O1,1001\r5\rG\r");
  machine.type("G\r");
  expect(pc(machine)).toBe(0x1001);
  expect(machine.type("J\r")).toContain("*lOwu{ka: 3");
});

test("traps on an opcode and on A", () => {
  const machine = debug("  mvi a,5\n  inr a\n  cma\n  hlt");
  machine.type("O6,2F\r5\rG\r");
  expect(pc(machine)).toBe(0x1003);
  const other = debug("  mvi a,5\n  inr a\n  cma\n  hlt");
  expect(other.type("O7,6\r5\rG\r")).toContain("*lOwu{ka: 2");
  expect(pc(other)).toBe(0x1003);
});

/** Address where a trap at 2000h stops the instruction; HLT is at the end. */
function trapped(instruction: string, set = "O1,2000\r") {
  const machine = debug(`  lxi h,2000h\n  ${instruction}\n  hlt`);
  return machine.type(`${set}5\rG\r`).match(/lOwu\{ka: (.)/)![1];
}

test("memory traps miss MVI M, arithmetic with M and XTHL", () => {
  for (const instruction of [
    "mov a,m",
    "mov m,a",
    "inr m",
    "dcr m",
    "sta 2000h",
    "lda 2000h",
    "shld 2000h",
    "lhld 2000h",
  ])
    expect([instruction, trapped(instruction)]).toEqual([instruction, "4"]);
  for (const instruction of [
    "mvi m,5",
    "add m",
    "cmp m",
    "ora m",
    "shld 1FFFh",
  ])
    expect([instruction, trapped(instruction)]).toEqual([instruction, "3"]);
});

test("the interval does not include its first address", () => {
  expect(trapped("mov a,m", "I2000,2010\r")).toBe("3");
  expect(trapped("mov a,m", "I1FFF,2010\r")).toBe("0");
  expect(trapped("mov a,m", "I1F00,2000\r")).toBe("0");
});

test("O0 removes every trap, not only trap 0", () => {
  const machine = debug("  hlt");
  machine.type("O1,1111\rO2,2222\r");
  machine.type("O1\r");
  expect(machine.type("O\r")).not.toContain("2222");
  machine.type("O1,1111\rO2,2222\r");
  expect(machine.type("O0\r")).not.toContain("1111");
});

test("monitor calls ask for a key", () => {
  const program = "  call 0F803h\n  mov b,a\n  call 0F812h\n  hlt";
  const machine = debug(program);
  machine.type("5\rG\r"); // a key typed earlier would only pause the run
  machine.type("Q");
  expect(machine.type(RUBOUT)).toContain("*lOwu{ka: 3");
  expect(machine.memory[0x7443]).toBe(0x51);
  expect(machine.memory[0x7449]).toBe(0);
  const back = debug(program);
  back.type("5\rG\r");
  expect(back.type(F5)).toEndWith(">");
  expect(pc(back)).toBe(0xf803);
});

test("other monitor calls run at full speed", () => {
  const machine = debug("  mvi c,'!'\n  call 0F809h\n  hlt");
  expect(machine.type("5\r1\rG\r")).toContain("!");
});

test("step mode: flags, subroutine without control, leaving", () => {
  const program = "  xra a\n  call sub\n  hlt\nsub: mvi b,3\nl: dcr b\n  jnz l\n  ret";
  const machine = debug(program);
  machine.type("G\r");
  machine.type(" ");
  expect(machine.memory[0x7448] & 0x40).toBe(0x40);
  machine.type(F2);
  expect(machine.memory[0x7448] & 0x40).toBe(0);
  machine.type(" ");
  expect(pc(machine)).toBe(0x1005);
  machine.type(F4);
  expect(pc(machine)).toBe(0x1004);
});

test("CALL 6403 enters the debugger, R leaves it", () => {
  const machine = new Machine(original);
  machine.load(0x1000, code("  call 6403h\n  mvi a,1\n  jmp 0F86Ch"));
  machine.cpu.sp = 0x3000;
  machine.cpu.jump(0x1000);
  expect(machine.type("")).toMatch(/1003: +MVI +A,01/);
  expect(machine.type("R")).toEndWith("[MONITOR]");
});

test("keys on the prompt: СТР is the editor, АР2 is the monitor", () => {
  // The text of the article says the opposite, its table 5 agrees.
  expect(new Machine(original).type("\x1f")).toContain("[EDITOR]");
  expect(new Machine(original).type("\x1b")).toContain("[MONITOR]");
});

test("the RAM limit is patched at 65D0, not at 65D5 as printed", () => {
  const patched = original.slice();
  patched.set([0x21, 0xff, 0x60], 0x65d0 - 0x6100);
  expect(new Machine(original).ramTop).toBe(0x75ff);
  expect(new Machine(patched).ramTop).toBe(0x60ff);
  expect(original[0x65d5 - 0x6100]).toBe(0x64); // the end of a CALL
});

test("A without an address sets PC to 0", () => {
  const machine = debug("  hlt");
  machine.type("A\r");
  expect(pc(machine)).toBe(0);
});

test("F6 = 1 compares AF as one word, but not the address of a jump", () => {
  const program = "  mvi a,12h\n  jmp 1007h\n  nop\n  nop\n  nop\n  hlt";
  // A = 12h, flags = 02h
  expect(debug(program).type("I\rO1,1202\r6\r5\rG\r")).toContain("ka: 4");
  // The target is caught as PC, after the jump and not before it.
  const machine = debug(program);
  machine.type("I\rO1,1007\r6\r5\rG\r");
  expect(pc(machine)).toBe(0x1007);
});

test("a jump not taken with F4 = 1 leaves its mark for the next one", () => {
  const machine = debug("  xra a\n  jnz 1000h\n  jmp 1007h\n  hlt");
  machine.type("1\r3\r4\rG\r");
  machine.type("  4"); // xra, jnz, then F4 off
  expect(machine.type(" ")).toContain("1004>1007");
});

test("U needs the assembler at 0800", () => {
  const machine = new Machine(original);
  expect(machine.type("UABC\r")).toContain("?");
  // A stand-in with the instruction the debugger looks for at 0B8F.
  machine.load(0x0b86, code("  lxi h,2000h\n  xra a\n  ret", 0x0b86));
  machine.load(0x0b8f, [0x11, 0x56, 0x10]);
  machine.load(0x084c, [0x00, 0x21]);
  machine.load(0x2100, [0xff]);
  machine.load(0x2000, [0x34, 0x12]);
  machine.load(0x1234, [0x78, 0x56]);
  expect(machine.type("UABC\r")).toContain("1234    5678");
  expect(Buffer.from(machine.memory.slice(0x1056, 0x105c)).toString()).toBe(
    "ABC   ",
  );
});

// Every directive once. Addresses inside the debugger are not printed.
const SESSION = [
  "H\r",
  "D1000,2\r",
  "\r",
  "Z1000,20\r",
  "F2000,200F,41\r",
  "L2000,200F\r",
  "M2000\r12\r\r34\r.",
  "L2003\rXY.",
  "S2000,200F,41\r",
  "W2000,200F,4141\r",
  "T2000,200F,2100\r",
  "K2000,210F\r",
  "D2100,1\r",
  "I\r",
  "I1100,1200\r",
  "O3,1005\r",
  "O6,2F\r",
  "?2\r",
  "X\r1234\r\r5678\r\r\r",
  "2\r",
  "A1000,1\r",
  "G\r",
  "    ",
  ".",
  "O\r",
  "I\r",
  "3\r4\r5\r",
  "G\r",
  "?1\r",
  "8\r",
  "A1000\rG\r",
  "D12345\r",
  "Q\r",
  "\x1b",
];

function play(image: Uint8Array, layout?: Layout) {
  const machine = debug(WORKOUT, image, layout);
  // The word on the empty stack is the address of prompt in the debugger.
  return SESSION.map((keys) =>
    machine.type(keys).replace(/(SP-75FD\/)..../g, "$1????"),
  );
}

test("session", () => {
  expect(play(original)).toMatchSnapshot();
});

// The program is placed so that it still ends below its variables, which move
// too. Zero bytes go in front of routines that nothing falls into. An address
// left as a number in the source breaks such a build.
const RAM_SHIFT = 0x20;

function shift(text: string, first: number, step: number) {
  const lines = text.split("\n");
  const result: string[] = [];
  let last = "";
  let started = false;
  let places = 0;
  let pads = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith("start:")) started = true;
    const header = line.startsWith(";---") && !lines[i - 1]?.startsWith(";");
    if (started && header && /^(jmp .*|ret|pchl)$/.test(last)) {
      if (places >= first && (places - first) % step === 0) {
        result.push("  db 0");
        pads++;
      }
      places++;
      last = "";
    }
    result.push(line);
    const code = line
      .replace(/;.*/, "")
      .replace(/^[@\w]+:/, "")
      .trim();
    if (code) last = code;
  }
  const moved = result
    .join("\n")
    .replace("org 6100h", `org ${0x6100 - pads}`)
    .replace(/^(ram +equ )7440h/m, `$1${0x7440 + RAM_SHIFT}`);
  return { text: moved, pads };
}

for (const [first, step] of [
  [0, 1],
  [0, 2],
  [1, 2],
  [3, 5],
]) {
  test(`moved code behaves the same: every ${step} from ${first}`, () => {
    const { text, pads } = shift(source, first, step);
    expect(pads).toBeGreaterThan(10);
    const data = assemble(
      text.replace(/\n\s*end\s*$/, "\n  dw start,poll_key\n  end\n"),
    );
    const image = data.subarray(0, -4);
    expect(image.length).toBe(original.length + pads);
    const [start, pollKey] = [data.length - 4, data.length - 2].map(
      (at) => data[at] | (data[at + 1] << 8),
    );
    const layout = {
      start,
      pollKey,
      end: LAYOUT.end,
      modes: LAYOUT.modes + RAM_SHIFT,
    };
    expect(play(image, layout)).toEqual(play(original));
  });
}
