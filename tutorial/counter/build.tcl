# build.tcl - one-command build of btn_counter (same steps as the Vivado GUI).
# Run inside tutorial/counter/:   vivado -mode batch -source build.tcl
set part xc7a100tcsg324-1
file mkdir out
read_verilog btn_counter.v ../../rtl/debounce.v   ;# debounce.v is reused from the mini-project
read_xdc     btn_counter.xdc
synth_design -top btn_counter -part $part
opt_design
place_design
route_design
report_utilization    -file out/utilization.rpt
report_timing_summary -file out/timing_summary.rpt
report_io             -file out/io.rpt
report_drc            -file out/drc.rpt
write_bitstream -force out/btn_counter.bit
