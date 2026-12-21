// place files you want to import through the `#lib` alias in this folder.

/** The one money formatter: whole rupees (sub-rupee precision is intentionally dropped), en-IN grouping, keeps the sign. `signed` adds an explicit '+'; `symbol: false` gives the bare number. */
export const formatInr = (n: number, { signed = false, symbol = true } = {}) =>
  (Math.round(n) || 0).toLocaleString("en-IN", {
    style: symbol ? "currency" : "decimal",
    currency: "INR",
    maximumFractionDigits: 0,
    signDisplay: signed ? "exceptZero" : "negative",
  });
