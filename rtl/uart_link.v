`timescale 1ns / 1ps

// uart_link.v - Talks to python/draw_ui.py over the USB-UART.
//   Laptop -> FPGA : 0xFF, then 784 pixel bytes (0..127)  -> written to draw_ram
//   FPGA -> Laptop : 32 hidden-neuron bytes, then 1 digit byte (after each run)
// 0xFF is never a pixel value, so it always restarts a frame (resync).
module uart_link #(
    parameter CLKS_PER_BIT = 868
) (
    input  wire         clk,
    input  wire         rst_n,
    input  wire         rx,
    output wire         tx,
    // drawn image -> draw_ram
    output reg          draw_we,
    output reg  [9:0]   draw_waddr,
    output reg  [7:0]   draw_wdata,
    output reg          frame_done,    // 1-clock pulse after pixel 783
    // result -> laptop
    input  wire         reply,         // 1-clock pulse: send the result now
    input  wire [255:0] hidden_flat,   // hidden[k] = hidden_flat[8k +: 8]
    input  wire [3:0]   digit
);

    // ---------------- receive the drawn image ----------------
    wire [7:0] rx_data;
    wire       rx_valid;

    uart_rx #(.CLKS_PER_BIT(CLKS_PER_BIT)) u_rx (
        .clk(clk), .rst_n(rst_n), .rx(rx), .data(rx_data), .valid(rx_valid)
    );

    reg        loading;
    reg [9:0]  count;

    always @(posedge clk) begin
        if (!rst_n) begin
            loading    <= 1'b0;
            count      <= 10'd0;
            draw_we    <= 1'b0;
            draw_waddr <= 10'd0;
            draw_wdata <= 8'd0;
            frame_done <= 1'b0;
        end else begin
            draw_we    <= 1'b0;
            frame_done <= 1'b0;
            if (rx_valid) begin
                if (rx_data == 8'hFF) begin
                    loading <= 1'b1;
                    count   <= 10'd0;
                end else if (loading) begin
                    draw_we    <= 1'b1;
                    draw_waddr <= count;
                    draw_wdata <= rx_data;
                    if (count == 10'd783) begin
                        loading    <= 1'b0;
                        frame_done <= 1'b1;
                    end else
                        count <= count + 10'd1;
                end
            end
        end
    end

    // ---------------- send the result back ----------------
    reg        sending;
    reg [5:0]  idx;              // 0..31 = hidden bytes, 32 = digit
    reg        tx_send;
    reg [7:0]  tx_byte;
    wire       tx_busy;

    uart_tx #(.CLKS_PER_BIT(CLKS_PER_BIT)) u_tx (
        .clk(clk), .rst_n(rst_n), .send(tx_send), .data(tx_byte), .tx(tx), .busy(tx_busy)
    );

    always @(posedge clk) begin
        if (!rst_n) begin
            sending <= 1'b0;
            idx     <= 6'd0;
            tx_send <= 1'b0;
            tx_byte <= 8'd0;
        end else begin
            tx_send <= 1'b0;
            if (!sending) begin
                if (reply) begin
                    sending <= 1'b1;
                    idx     <= 6'd0;
                end
            end else if (!tx_busy && !tx_send) begin
                tx_byte <= (idx == 6'd32) ? {4'd0, digit} : hidden_flat[idx * 8 +: 8];
                tx_send <= 1'b1;
                if (idx == 6'd32)
                    sending <= 1'b0;
                else
                    idx <= idx + 6'd1;
            end
        end
    end

endmodule
