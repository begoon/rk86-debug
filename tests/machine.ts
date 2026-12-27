// Bare 8080 with the monitor calls trapped: a queue of keys and a text
// output. The CPU and the monitor ROM are in rk86/.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { I8080 } from "./rk86/i8080.ts";

const MONITOR = readFileSync(join(import.meta.dir, "rk86/mon32.bin"));
const RAM_TOP = 0x75ff;

export type Layout = {
  start: number; // cold start
  end: number; // first byte after the program; everything below is protected
  pollKey: number; // poll_key: reads the keyboard while a program runs
  modes: number; // the cell with the mode flags
};

export const LAYOUT: Layout = {
  start: 0x6400,
  end: 0x7400,
  pollKey: 0x6709,
  modes: 0x7494,
};

export function createCpu(
  memory: Uint8Array,
  write = (address: number, value: number) => {
    memory[address] = value;
  },
): I8080 {
  return new I8080({
    memory: {
      read: (address: number) => memory[address & 0xffff],
      write: (address: number, value: number) => write(address & 0xffff, value),
    },
    io: { input: () => 0xff, output: () => {}, interrupt: () => {} },
  } as unknown as ConstructorParameters<typeof I8080>[0]);
}

const SHOWN: Record<number, string> = { 0x0a: "\n", 0x0e: "→", 0x1d: "←" };

export class Machine {
  memory = new Uint8Array(0x10000);
  output = "";
  ramTop = 0; // what the debugger gave to the monitor
  cpu: I8080;
  protect: [number, number] = [0, 0]; // no writes to first <= address < last
  private keys: number[] = [];

  constructor(
    image: Uint8Array,
    private layout = LAYOUT,
  ) {
    const { memory } = this;
    const from = layout.end - image.length;
    memory.set(MONITOR.subarray(0, 2048), 0xf800);
    memory.set(image, from);
    this.cpu = createCpu(memory, (address, value) => {
      const [first, last] = this.protect;
      if (
        (address >= from && address < layout.end) ||
        (address >= first && address < last)
      )
        throw new Error(`write to ${address.toString(16)}`);
      if (address < 0xf800) memory[address] = value;
    });
    this.cpu.sp = RAM_TOP;
    this.cpu.jump(layout.start);
    this.run();
  }

  private print(code: number) {
    if (code === 8) this.output = this.output.slice(0, -1);
    else if (code >= 32) this.output += String.fromCharCode(code & 127);
    else this.output += SHOWN[code] ?? "";
  }

  /** Runs until the debugger waits for a key and there is none. */
  private run() {
    const { cpu, memory, layout } = this;
    for (let count = 0; count < 2e7; count++) {
      switch (cpu.pc) {
        case 0xf803:
          if (!this.keys.length) return;
          cpu.set_a(this.keys.shift()!);
          break;
        case 0xf809:
          this.print(cpu.c());
          break;
        case 0xf818:
          for (let address = cpu.hl(); memory[address]; address++)
            this.print(memory[address]);
          break;
        case 0xf81b: {
          // Keys are given only to the main loop, one press at a time.
          const caller = memory[cpu.sp] | (memory[cpu.sp + 1] << 8);
          const polled = caller === layout.pollKey + 3;
          if (polled && !this.keys.length && memory[layout.modes] & 0x10)
            return;
          cpu.set_a(polled && this.keys.length ? this.keys.shift()! : 0xff);
          break;
        }
        case 0xf81e:
          cpu.set_rp(4, 0x0308);
          break;
        case 0xf830:
          cpu.set_rp(4, RAM_TOP);
          break;
        case 0xf833:
          this.ramTop = cpu.hl();
          break;
        case 0xf86c:
        case 0x0000:
          this.output += cpu.pc ? "[MONITOR]" : "[EDITOR]";
          return;
        default:
          cpu.instruction();
          continue;
      }
      cpu.pc = cpu.ret();
    }
    throw new Error("instruction limit");
  }

  load(address: number, bytes: ArrayLike<number>) {
    this.memory.set(bytes, address);
  }

  /** Types the keys and returns what was printed. */
  type(text: string): string {
    this.output = "";
    for (const char of text) this.keys.push(char.charCodeAt(0));
    this.run();
    return this.output;
  }
}
