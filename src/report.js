/** Tiny table formatter - no dependencies. */
export function formatTable(rows, columns) {
  if (!rows.length) return "";
  const cells = rows.map((row) =>
    columns.map((column) => {
      const value = row[column.key];
      return value == null ? "" : String(value);
    }),
  );
  const widths = columns.map((column, index) =>
    Math.max(column.label.length, ...cells.map((row) => row[index].length)),
  );
  const line = (values) => values.map((value, index) => value.padEnd(widths[index])).join("  ").trimEnd();
  const out = [line(columns.map((column) => column.label))];
  out.push(line(widths.map((width) => "-".repeat(width))));
  for (const row of cells) out.push(line(row));
  return out.join("\n");
}

export function truncate(value, length) {
  const text = String(value ?? "");
  return text.length > length ? text.slice(0, length - 1) + "…" : text;
}
