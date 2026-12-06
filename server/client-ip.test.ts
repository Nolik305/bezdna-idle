import { describe, expect, it } from "vitest";
import { clientIpOf } from "./client-ip.ts";

describe("ключ rate limit берётся у прокси, а не из заголовка клиента", () => {
  it("X-Real-IP важнее подставленного X-Forwarded-For", () => {
    // Так приходит запрос, где игрок сам написал «X-Forwarded-For: 1.2.3.4»:
    // nginx дописывает настоящего пира в конец, а первый элемент — выдумка.
    const ip = clientIpOf(
      { "x-real-ip": "95.173.120.5", "x-forwarded-for": "1.2.3.4, 95.173.120.5" },
      "127.0.0.1",
    );
    expect(ip).toBe("95.173.120.5");
  });

  it("без X-Real-IP берётся последний элемент списка, а не первый", () => {
    const ip = clientIpOf({ "x-forwarded-for": "10.0.0.1, 10.0.0.2, 84.22.17.9" }, "127.0.0.1");
    expect(ip).toBe("84.22.17.9");
  });

  it("один элемент списка читается как адрес", () => {
    expect(clientIpOf({ "x-forwarded-for": "84.22.17.9" }, "127.0.0.1")).toBe("84.22.17.9");
  });

  it("пустые заголовки не выдумывают адрес", () => {
    expect(clientIpOf({ "x-real-ip": "   ", "x-forwarded-for": "" }, "84.22.17.9")).toBe("84.22.17.9");
    expect(clientIpOf({}, undefined)).toBe("unknown");
  });

  it("повторный заголовок массивом не ломает разбор", () => {
    expect(clientIpOf({ "x-forwarded-for": ["1.2.3.4, 5.6.7.8"] }, "127.0.0.1")).toBe("5.6.7.8");
  });

  it("trustProxy=false смотрит только в сокет", () => {
    const ip = clientIpOf({ "x-real-ip": "95.173.120.5", "x-forwarded-for": "1.2.3.4" }, "127.0.0.1", false);
    expect(ip).toBe("127.0.0.1");
  });
});
