# program.tcl - load out/sw_display.bit onto the connected board.
#   vivado -mode batch -source program.tcl
open_hw_manager
connect_hw_server
open_hw_target
set dev [lindex [get_hw_devices xc7a100t*] 0]
current_hw_device $dev
set_property PROGRAM.FILE {out/sw_display.bit} $dev
program_hw_devices $dev
puts "DONE pin: [get_property REGISTER.CONFIG_STATUS.BIT14_DONE_PIN $dev]"
close_hw_manager
