# Load the MNIST accelerator bitstream onto the connected Nexys A7-100T.
# Run from the repository root (after build_vivado.tcl has made the .bit):
#   vivado -mode batch -source program_vivado.tcl
open_hw_manager
connect_hw_server
open_hw_target
set dev [lindex [get_hw_devices xc7a100t*] 0]
current_hw_device $dev
set_property PROGRAM.FILE {build/vivado/nexys_top.bit} $dev
program_hw_devices $dev
puts "DONE pin: [get_property REGISTER.CONFIG_STATUS.BIT14_DONE_PIN $dev]"
close_hw_manager
