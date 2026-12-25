/** A card bill is paid once payments (or "mark paid") cover the statement balance. */
export const isPaid = (s: {
  statementBalance: number | null;
  amountPaid: number;
}) => s.amountPaid >= (s.statementBalance ?? 0) - 0.01;
