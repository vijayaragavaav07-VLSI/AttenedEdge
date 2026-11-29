// ============================================================================
// File: uart_rx.v
// Module: 115200 Baud 8N1 UART Receiver at 100MHz Input Clock
// CLKS_PER_BIT = 100,000,000 / 115,200 = 868
// ============================================================================
`timescale 1ns / 1ps

module uart_rx #(
    parameter CLKS_PER_BIT = 868
)(
    input  wire       clk,
    input  wire       rx_serial,
    output reg        rx_done,
    output reg  [7:0] rx_byte
);

    localparam IDLE         = 3'd0;
    localparam RX_START_BIT = 3'd1;
    localparam RX_DATA_BITS = 3'd2;
    localparam RX_STOP_BIT  = 3'd3;
    localparam CLEANUP      = 3'd4;

    reg [2:0]  state = IDLE;
    reg [15:0] clk_count = 0;
    reg [2:0]  bit_index = 0;
    reg [7:0]  rx_byte_reg = 0;

    always @(posedge clk) begin
        case (state)
            IDLE: begin
                rx_done   <= 1'b0;
                clk_count <= 0;
                bit_index <= 0;
                if (rx_serial == 1'b0)
                    state <= RX_START_BIT;
                else
                    state <= IDLE;
            end

            RX_START_BIT: begin
                if (clk_count == (CLKS_PER_BIT - 1) / 2) begin
                    if (rx_serial == 1'b0) begin
                        clk_count <= 0;
                        state     <= RX_DATA_BITS;
                    end else
                        state <= IDLE;
                end else begin
                    clk_count <= clk_count + 1;
                    state     <= RX_START_BIT;
                end
            end

            RX_DATA_BITS: begin
                if (clk_count < CLKS_PER_BIT - 1) begin
                    clk_count <= clk_count + 1;
                    state     <= RX_DATA_BITS;
                end else begin
                    clk_count            <= 0;
                    rx_byte_reg[bit_index] <= rx_serial;
                    if (bit_index < 7) begin
                        bit_index <= bit_index + 1;
                        state     <= RX_DATA_BITS;
                    end else begin
                        bit_index <= 0;
                        state     <= RX_STOP_BIT;
                    end
                end
            end

            RX_STOP_BIT: begin
                if (clk_count < CLKS_PER_BIT - 1) begin
                    clk_count <= clk_count + 1;
                    state     <= RX_STOP_BIT;
                end else begin
                    rx_done   <= 1'b1;
                    rx_byte   <= rx_byte_reg;
                    clk_count <= 0;
                    state     <= CLEANUP;
                end
            end

            CLEANUP: begin
                rx_done <= 1'b0;
                state   <= IDLE;
            end

            default: state <= IDLE;
        endcase
    end
endmodule
