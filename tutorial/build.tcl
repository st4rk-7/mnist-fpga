# build.tcl - one-command build of the tutorial design (same steps as the GUI).
# Run inside the tutorial/ folder:
#   vivado -mode batch -source build.tcl
set part xc7a100tcsg324-1
file mkdir out
read_verilog sw_display.v
read_xdc     sw_display.xdc
synth_design -top sw_display -part $part
opt_design
place_design
route_design
report_utilization -file out/utilization.rpt
report_io          -file out/io.rpt
report_drc         -file out/drc.rpt
write_bitstream -force out/sw_display.bit
