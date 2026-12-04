`timescale 1ns / 1ps

// draw_ram.v - Holds the 28x28 image drawn on the laptop (784 bytes).
// One write port (from uart_link), two read ports with 1-clock latency
// like rom_image: port A for the accelerator, port B for the VGA screen.
module draw_ram (
    input  wire       clk,
    input  wire       we,
    input  wire [9:0] waddr,
    input  wire [7:0] wdata,
    input  wire [9:0] addr_a,
    output reg  [7:0] data_a,
    input  wire [9:0] addr_b,
    output reg  [7:0] data_b
);

    reg [7:0] mem [0:783];

    always @(posedge clk) begin
        if (we)
            mem[waddr] <= wdata;
    end

    always @(posedge clk) data_a <= mem[addr_a];
    always @(posedge clk) data_b <= mem[addr_b];

endmodule
