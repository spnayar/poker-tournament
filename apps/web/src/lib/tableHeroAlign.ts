/**
 * Offsets so footer Deal controls sit under the felt/hero column instead of
 * the full footer (Action Log / Zoom faces shift the table off viewport center).
 */
export function tableHeroAlignOffsets(opts: {
  tableLeft: number;
  tableWidth: number;
  contentLeft: number;
  contentWidth: number;
  padLeft: number;
  padRight: number;
}): { left: number; width: number; centerX: number } {
  const left = Math.max(0, opts.tableLeft - opts.contentLeft - opts.padLeft);
  const avail = Math.max(0, opts.contentWidth - opts.padLeft - opts.padRight - left);
  const width = Math.min(Math.max(0, opts.tableWidth), avail);
  return {
    left,
    width,
    centerX: opts.tableLeft + opts.tableWidth / 2,
  };
}
