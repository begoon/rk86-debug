asm8080 := "bunx --bun --no-install asm8080"

default: verify test

install:
    bun install --frozen-lockfile

# build/debug.bin, .pki, .lst, .sym
build: install
    mkdir -p build
    {{asm8080}} src/debug.asm -l -o build
    {{asm8080}} src/debug.asm --format pki -o build

# byte-for-byte comparison with the published program
verify: build
    cmp build/debug.pki original/DEBUG.PKI
    @echo "identical to original/DEBUG.PKI"

# behaviour, and the same with every routine moved
test: install
    bun test
