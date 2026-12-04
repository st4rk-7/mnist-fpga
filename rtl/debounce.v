`timescale 1ns / 1ps

// debounce.v - Synchronize a mechanical push-button, filter contact bounce,
// and produce a 1-clock rising-edge pulse when pressed.
module debounce #(
    parameter COUNT_MAX = 20'd1_000_000  // 10 ms at 100 MHz
) (
    input  wire clk,
    input  wire rst_n,
    input  wire btn_in,
    output reg  btn_clean,
    output reg  btn_pulse
);

    // 2-flip-flop synchronizer (prevents metastability on asynchronous button input)
    reg sync_0;
    reg sync_1;

    always @(posedge clk) begin
        if (!rst_n) begin
            sync_0 <= 1'b0;
            sync_1 <= 1'b0;
        end else begin
            sync_0 <= btn_in;
            sync_1 <= sync_0;
        end
    end

    // Stability counter + debounced level + 1-clock rising-edge pulse
    reg [19:0] cnt;
    reg        btn_prev;

    always @(posedge clk) begin
        if (!rst_n) begin
            cnt       <= 20'd0;
            btn_clean <= 1'b0;
            btn_prev  <= 1'b0;
            btn_pulse <= 1'b0;
        end else begin
            if (sync_1 == btn_clean) begin
                cnt <= 20'd0;
            end else if (cnt == COUNT_MAX - 1) begin
                btn_clean <= sync_1;
                cnt       <= 20'd0;
            end else begin
                cnt <= cnt + 20'd1;
            end

            btn_prev  <= btn_clean;
            btn_pulse <= btn_clean & ~btn_prev;
        end
    end

endmodule
