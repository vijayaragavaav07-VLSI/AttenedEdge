// ============================================================================
// File: uart_tx.v
// Module: 115200 Baud 8N1 UART Transmitter at 100MHz Input Clock
// CLKS_PER_BIT = 100,000,000 / 115,200 = 868
// ============================================================================
`timescale 1ns / 1ps

module uart_tx #(
    parameter CLKS_PER_BIT = 868
)(
    input  wire       clk,
    input  wire       tx_start,
    input  wire [7:0] tx_byte,
    output reg        tx_active,
    output reg        tx_serial,
    output reg        tx_done
);

    localparam IDLE         = 3'd0;
    localparam TX_START_BIT = 3'd1;
    localparam TX_DATA_BITS = 3'd2;
    localparam TX_STOP_BIT  = 3'd3;
    localparam CLEANUP      = 3'd4;

    reg [2:0]  state = IDLE;
    reg [15:0] clk_count = 0;
    reg [2:0]  bit_index = 0;
    reg [7:0]  tx_byte_reg = 0;

    always @(posedge clk) begin
        case (state)
            IDLE: begin
                tx_serial <= 1'b1;
                tx_done   <= 1'b0;
                clk_count <= 0;
                bit_index <= 0;
                if (tx_start == 1'b1) begin
                    tx_active   <= 1'b1;
                    tx_byte_reg <= tx_byte;
                    state       <= TX_START_BIT;
                end else begin
                    tx_active <= 1'b0;
                    state     <= IDLE;
                end
            end

            TX_START_BIT: begin
                tx_serial <= 1'b0;
                if (clk_count < CLKS_PER_BIT - 1) begin
                    clk_count <= clk_count + 1;
                    state     <= TX_START_BIT;
                end else begin
                    clk_count <= 0;
                    state     <= TX_DATA_BITS;
                end
            end

            TX_DATA_BITS: begin
                tx_serial <= tx_byte_reg[bit_index];
                if (clk_count < CLKS_PER_BIT - 1) begin
                    clk_count <= clk_count + 1;
                    state     <= TX_DATA_BITS;
                end else begin
                    clk_count <= 0;
                    if (bit_index < 7) begin
                        bit_index <= bit_index + 1;
                        state     <= TX_DATA_BITS;
                    end else begin
                        bit_index <= 0;
                        state     <= TX_STOP_BIT;
                    end
                end
            end

            TX_STOP_BIT: begin
                tx_serial <= 1'b1;
                if (clk_count < CLKS_PER_BIT - 1) begin
                    clk_count <= clk_count + 1;
                    state     <= TX_STOP_BIT;
                end else begin
                    tx_done   <= 1'b1;
                    clk_count <= 0;
                    state     <= CLEANUP;
                    tx_active <= 1'b0;
                end
            end

            CLEANUP: begin
                tx_done <= 1'b1;
                state   <= IDLE;
            end

            default: state <= IDLE;
        endcase
    end
endmodule
