# Non-project Vivado build script for Digilent Nexys A7-100T.
# Run from the repository root so $readmemh("data/*.hex") resolves directly:
#   bash -c 'source /home/st4rk/Xilinx/2026.1/Vivado/settings64.sh && vivado -mode batch -source build_vivado.tcl'

set part "xc7a100tcsg324-1"
set top_module "nexys_top"
set out_dir "build/vivado"

file mkdir $out_dir

# Read all Verilog RTL modules and constraints
read_verilog [glob rtl/*.v]
read_xdc constraints/Nexys-A7-100T-Master.xdc

# Synthesize, place, route, and generate bitstream
synth_design -top $top_module -part $part
report_utilization -file "$out_dir/post_synth_util.rpt"

opt_design
place_design
phys_opt_design
route_design

report_utilization    -file "$out_dir/post_route_util.rpt"
report_timing_summary -file "$out_dir/post_route_timing.rpt"

write_bitstream -force "$out_dir/${top_module}.bit"

puts "=== Bitstream written to $out_dir/${top_module}.bit ==="
