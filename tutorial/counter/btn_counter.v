`timescale 1ns / 1ps

// btn_counter.v - press BTNC to count 0,1,2 ... F on the rightmost 7-segment digit.
//   SW0 = 1 : the press goes through debounce.v (from our mini-project) -> +1 per press
//   SW0 = 0 : the raw button edge is used -> contact bounce can add 2, 3, 4 ... per press
// LEDs LD3..LD0 show the same count in binary. CPU_RESETN sets the count back to 0.
//
// SKELETON: fill in the 5 TODOs. Keep the signal names below: the testbench and
// the tutorial's waveform figure read clean_pulse, raw_pulse, step and count.
module btn_counter #(
    parameter DEBOUNCE_CYCLES = 20'd1_000_000   // 10 ms at 100 MHz (testbench uses 4)
) (
    input  wire       CLK100MHZ,    // 100 MHz board clock
    input  wire       CPU_RESETN,   // red reset button, active-low
    input  wire       BTNC,         // centre push-button
    input  wire       SW0,          // 1 = debounce on, 0 = raw button
    output wire [3:0] LED,          // count in binary
    output reg  [6:0] SEG,          // segments {CG..CA}, active-low
    output wire       DP,           // decimal point, active-low
    output wire [7:0] AN            // digit enables, active-low
);

    wire       clean_pulse;         // 1-clock pulse per press, from debounce.v
    wire       raw_pulse;           // 1-clock pulse on every raw rising edge
    wire       step;                // the pulse that the counter uses
    reg  [3:0] count;               // 0..15, wraps after F

    // ---- Path 1: our mini-project debounce module (unchanged) ----
    debounce #(
        .COUNT_MAX(DEBOUNCE_CYCLES)
    ) u_db (
        .clk       (CLK100MHZ),
        .rst_n     (CPU_RESETN),
        .btn_in    (BTNC),
        .btn_clean (),              // not used here
        .btn_pulse (clean_pulse)
    );

    // ---- Path 2: no debounce, only a 2-FF synchroniser + edge detector ----
    reg raw_s0, raw_s1, raw_prev;
    always @(posedge CLK100MHZ) begin
        if (!CPU_RESETN) begin
            raw_s0   <= 1'b0;
            raw_s1   <= 1'b0;
            raw_prev <= 1'b0;
        end else begin
            raw_s0   <= BTNC;
            raw_s1   <= raw_s0;
            raw_prev <= raw_s1;
        end
    end

    // TODO 1: raw_pulse is 1 for one clock when raw_s1 is 1 and raw_prev is 0
    //         (same idea as btn_pulse in debounce.v).   -> 1 AND gate + 1 NOT gate
    // assign raw_pulse = ...

    // TODO 2: step = clean_pulse when SW0 is 1, else raw_pulse.   -> a 2-to-1 MUX
    // assign step = ...

    // TODO 3: the 4-bit counter. Synchronous reset to 0 when CPU_RESETN is 0;
    //         otherwise add 1 when step is 1.   -> 4 flip-flops + a 4-bit adder
    // always @(posedge CLK100MHZ) begin
    //     ...
    // end

    // TODO 4: LED shows count; only the rightmost digit on (AN0 = 0); DP off (1).
    // assign LED = ...
    // assign AN  = ...
    // assign DP  = ...

    // TODO 5: hex-to-7-segment decoder for count. Copy the case table from
    //         tutorial/sw_display.v (change SW to count). Keep the default branch.
    // always @(*) begin
    //     case (count)
    //         ...
    //     endcase
    // end

endmodule
