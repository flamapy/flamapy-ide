/** Save what a chart.js chart shows as a PNG file. */
export function savePng(chart, name, saveFile) {
  chart?.canvas.toBlob((blob) => blob && saveFile(name, blob));
}
