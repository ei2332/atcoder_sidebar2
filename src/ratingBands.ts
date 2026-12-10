export const RATING_BANDS = [
    {label: '灰', minimum: -Infinity, color: '#808080'},
    {label: '茶', minimum: 400, color: '#804000'},
    {label: '緑', minimum: 800, color: '#008000'},
    {label: '水', minimum: 1200, color: '#00c0c0'},
    {label: '青', minimum: 1600, color: '#0000ff'},
    {label: '黄', minimum: 2000, color: '#c0c000'},
    {label: '橙', minimum: 2400, color: '#ff8000'},
    {label: '赤', minimum: 2800, color: '#ff0000'},
];

export function ratingColor(value: number) {
    const index = Math.max(0, Math.min(Math.floor(value / 400), RATING_BANDS.length - 1));
    return RATING_BANDS[index].color;
}
