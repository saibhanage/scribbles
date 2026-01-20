export interface Point {
    x: number;
    y: number;
}

export interface Stroke {
    id: string;
    points: Point[];
    color: string;
    size: number;
    type: 'brush' | 'eraser';
}
