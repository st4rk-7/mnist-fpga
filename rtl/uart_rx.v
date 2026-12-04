`timescale 1ns / 1ps

// uart_rx.v - UART receiver, 8 data bits, no parity, 1 stop bit (8N1), LSB first.
// CLKS_PER_BIT = clock / baud. 100 MHz / 115200 = 868.
module uart_rx #(
    parameter CLKS_PER_BIT = 868
) (
    input  wire       clk,
    input  wire       rst_n,
    input  wire       rx,       // serial line from the laptop (idle = 1)
    output reg  [7:0] data,     // received byte
    output reg        valid     // 1-clock pulse when data is new
);

    localparam [1:0] IDLE = 2'd0, START = 2'd1, DATA = 2'd2, STOP = 2'd3;

    reg        rx_s1, rx_s2;    // 2 flip-flops: rx comes from outside the clock domain
    reg [1:0]  state;
    reg [15:0] cnt;
    reg [2:0]  bit_idx;
    reg [7:0]  shift;

    always @(posedge clk) begin
        if (!rst_n) begin
            rx_s1   <= 1'b1;
            rx_s2   <= 1'b1;
            state   <= IDLE;
            cnt     <= 16'd0;
            bit_idx <= 3'd0;
            shift   <= 8'd0;
            data    <= 8'd0;
            valid   <= 1'b0;
        end else begin
            rx_s1 <= rx;
            rx_s2 <= rx_s1;
            valid <= 1'b0;

            case (state)
                IDLE: begin
                    cnt <= 16'd0;
                    if (!rx_s2)
                        state <= START;              // falling edge = start bit
                end

                START: begin                         // wait to the middle of the start bit
                    if (cnt == CLKS_PER_BIT / 2 - 1) begin
                        cnt     <= 16'd0;
                        bit_idx <= 3'd0;
                        state   <= rx_s2 ? IDLE : DATA;  // still low = real start bit
                    end else
                        cnt <= cnt + 16'd1;
                end

                DATA: begin                          // sample each bit in its middle
                    if (cnt == CLKS_PER_BIT - 1) begin
                        cnt   <= 16'd0;
                        shift <= {rx_s2, shift[7:1]};
                        if (bit_idx == 3'd7)
                            state <= STOP;
                        else
                            bit_idx <= bit_idx + 3'd1;
                    end else
                        cnt <= cnt + 16'd1;
                end

                default: begin                       // STOP: middle of the stop bit
                    if (cnt == CLKS_PER_BIT - 1) begin
                        cnt   <= 16'd0;
                        state <= IDLE;
                        if (rx_s2) begin             // stop bit must be 1, else drop the byte
                            data  <= shift;
                            valid <= 1'b1;
                        end
                    end else
                        cnt <= cnt + 16'd1;
                end
            endcase
        end
    end

endmodule
