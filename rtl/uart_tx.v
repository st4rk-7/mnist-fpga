`timescale 1ns / 1ps

// uart_tx.v - UART transmitter, 8N1, LSB first.
module uart_tx #(
    parameter CLKS_PER_BIT = 868
) (
    input  wire       clk,
    input  wire       rst_n,
    input  wire       send,     // 1-clock pulse: start sending data
    input  wire [7:0] data,
    output reg        tx,       // serial line to the laptop (idle = 1)
    output wire       busy
);

    reg [9:0]  frame;           // {stop, data[7:0], start}, shifted out LSB first
    reg [3:0]  bit_cnt;
    reg [15:0] cnt;
    reg        active;

    assign busy = active;

    always @(posedge clk) begin
        if (!rst_n) begin
            tx      <= 1'b1;
            frame   <= 10'h3FF;
            bit_cnt <= 4'd0;
            cnt     <= 16'd0;
            active  <= 1'b0;
        end else if (!active) begin
            tx <= 1'b1;
            if (send) begin
                frame   <= {1'b1, data, 1'b0};
                bit_cnt <= 4'd0;
                cnt     <= 16'd0;
                active  <= 1'b1;
            end
        end else begin
            tx <= frame[0];
            if (cnt == CLKS_PER_BIT - 1) begin
                cnt   <= 16'd0;
                frame <= {1'b1, frame[9:1]};
                if (bit_cnt == 4'd9)
                    active <= 1'b0;
                else
                    bit_cnt <= bit_cnt + 4'd1;
            end else
                cnt <= cnt + 16'd1;
        end
    end

endmodule
