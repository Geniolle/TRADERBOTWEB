import { describe, expect, it } from "vitest";
import { buildStrategySection } from "./buildStrategies";
import type { MarketStrategyInput } from "../types/strategy";

const candle = (high: number, low: number, open: number, close: number) => ({
  open,
  high,
  low,
  close,
});

function pullbackScore(input: MarketStrategyInput): number {
  const section = buildStrategySection(input);
  const card = section.cards.find((item) => item.id === "strategy-pullback");
  if (!card) throw new Error("card de pullback ausente");
  return card.score;
}

const bullishBase: MarketStrategyInput = {
  trendLabel: "Alta",
  currentPrice: 101,
  ema9: 101,
  ema21: 100,
  cloudBiasLabel: "Preço acima da nuvem",
  rsiValue: 55,
  adxValue: 22,
  macdBiasLabel: "Compradora",
  macdHistogram: 0.1,
  volumeLabel: "Normal",
  recentCandles: [],
};

describe("score do pullback", () => {
  it("soma tendência, toque e rejeição quando há recuo até a zona EMA 9/21", () => {
    const input: MarketStrategyInput = {
      ...bullishBase,
      recentCandles: [
        candle(104, 102, 103, 103.5),
        candle(100.5, 99.5, 100, 101.2), // toca a zona 100-101 e fecha acima
      ],
    };
    // EMA ordem 10 + nuvem 10 + toque 25 + rejeição 20 + RSI 10 + ADX 5 + MACD 10
    expect(pullbackScore(input)).toBe(90);
  });

  it("limita a 54 quando não houve toque na zona", () => {
    const input: MarketStrategyInput = {
      ...bullishBase,
      recentCandles: [candle(105, 104, 104.5, 105), candle(106, 105, 105.5, 106)],
    };
    expect(pullbackScore(input)).toBeLessThanOrEqual(54);
  });

  it("sem candles recentes não pontua toque", () => {
    expect(pullbackScore(bullishBase)).toBeLessThanOrEqual(54);
  });

  it("nunca passa de 100", () => {
    const input: MarketStrategyInput = {
      ...bullishBase,
      rsiValue: 58,
      adxValue: 25,
      macdBiasLabel: "Compradora",
      volumeLabel: "Normal",
      recentCandles: [candle(100.5, 99.5, 100, 101.2)],
    };
    expect(pullbackScore(input)).toBeLessThanOrEqual(100);
  });

  it("venda espelhada: toque e rejeição vendedores", () => {
    const input: MarketStrategyInput = {
      trendLabel: "Baixa",
      currentPrice: 99,
      ema9: 99,
      ema21: 100,
      cloudBiasLabel: "Preço abaixo da nuvem",
      rsiValue: 45,
      adxValue: 22,
      macdBiasLabel: "Vendedora",
      macdHistogram: -0.1,
      volumeLabel: "Normal",
      recentCandles: [candle(100.5, 99.5, 100, 98.8)], // toca 99-100 e fecha abaixo
    };
    expect(pullbackScore(input)).toBe(90);
  });
});
