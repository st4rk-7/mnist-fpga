#!/bin/bash
# Run every testbench in tb/ and print one line per test. Run from the repo root.
mkdir -p build
fails=0
for t in tb/tb_*.v; do
    n=$(basename "$t" .v)
    if iverilog -g2005 -Wall -o "build/$n" "$t" rtl/*.v && vvp -n "build/$n" > "build/$n.out"; then
        if grep -q FAIL "build/$n.out"; then r=FAIL; else r=PASS; fi
    else
        r="ERROR"
    fi
    [ "$r" = PASS ] || fails=$((fails + 1))
    echo "$r  $n"
done
echo "$fails testbench(es) failed"
exit $fails
