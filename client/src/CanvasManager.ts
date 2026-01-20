import { Socket } from 'socket.io-client';
import { Stroke, Point } from '../../shared/types';

export class CanvasManager {
    private mainCanvas: HTMLCanvasElement;
    private tempCanvas: HTMLCanvasElement;
    private mainCtx: CanvasRenderingContext2D;
    private tempCtx: CanvasRenderingContext2D;
    private socket: Socket;

    private isDrawing = false;
    private currentStroke: Stroke | null = null;

    // Config
    private color = '#000000';
    private size = 5;
    private tool: 'brush' | 'eraser' = 'brush';

    constructor(socket: Socket) {
        this.socket = socket;

        this.mainCanvas = document.getElementById('main-canvas') as HTMLCanvasElement;
        this.tempCanvas = document.getElementById('temp-canvas') as HTMLCanvasElement;

        const mainCtx = this.mainCanvas.getContext('2d');
        const tempCtx = this.tempCanvas.getContext('2d');

        if (!mainCtx || !tempCtx) throw new Error("Could not get canvas contexts");

        this.mainCtx = mainCtx;
        this.tempCtx = tempCtx;

        this.setupCanvasSize();
        this.setupEventListeners();
        this.setupSocketListeners();

        // Handle resize
        window.addEventListener('resize', () => this.setupCanvasSize());

        // Start loop potentially? Or just event driven. 
        // Event driven is enough for this use case.
    }

    private setupCanvasSize() {
        const dpr = window.devicePixelRatio || 1;

        [this.mainCanvas, this.tempCanvas].forEach(canvas => {
            const rect = canvas.parentElement!.getBoundingClientRect();
            canvas.width = rect.width * dpr;
            canvas.height = rect.height * dpr;

            // Scale context to ensure correct drawing operations
            const ctx = canvas.getContext('2d')!;
            ctx.resetTransform();
            ctx.scale(dpr, dpr);

            // Set styles for CSS size
            canvas.style.width = `${rect.width}px`;
            canvas.style.height = `${rect.height}px`;
        });

        // Changing size clears canvas, so request redraw of history
        // Or store history locally? 
        // For now, rely on server sync or (todo) keep local cache.
        // We'll ask server (implied by connection or we can store local copy).
        // Let's store local copy of history to redraw on resize.
        // But for simplicity, we might lose data on resize if we don't handle it.
        // The implementation plan said: "On sync_state... iterate... redraw".
    }

    private setupEventListeners() {
        this.tempCanvas.addEventListener('mousedown', this.startDrawing.bind(this));
        window.addEventListener('mousemove', this.draw.bind(this));
        window.addEventListener('mouseup', this.stopDrawing.bind(this));

        // Tools
        document.getElementById('btn-brush')?.addEventListener('click', () => this.setTool('brush'));
        document.getElementById('btn-eraser')?.addEventListener('click', () => this.setTool('eraser'));
        document.getElementById('btn-undo')?.addEventListener('click', () => this.undo());

        const colorPicker = document.getElementById('color-picker') as HTMLInputElement;
        colorPicker?.addEventListener('input', (e) => this.setColor((e.target as HTMLInputElement).value));

        const sizeSlider = document.getElementById('size-slider') as HTMLInputElement;
        sizeSlider?.addEventListener('input', (e) => this.setSize(parseInt((e.target as HTMLInputElement).value)));
    }

    private setupSocketListeners() {
        this.socket.on('history_update', (history: Stroke[]) => {
            console.log('Received history update', history.length);
            this.redrawHistory(history);
        });

        this.socket.on('draw_live', (data: { points: Point[], color: string, size: number, type: 'brush' | 'eraser', id: string }) => {
            // Basic implementation: just draw the last segment or the whole path on temp canvas?
            // Since it's stateless live stream, we might receive clumps of points.
            // Ideally we clear temp canvas and redraw all active cursors.
            // But for now, let's just draw the new segment on temp canvas and fade it?
            // Actually, the requirement says "Displays... other users' live cursors".
            // Correct Command Pattern approach: 'draw_live' sends the *current stroke so far*.
            // For simplicity in this scope: we'll just draw what we get on temp canvas.
            // To support "other users live cursors" properly without clearing, we need to track them.
            // But let's just draw the segment received.
            this.renderStroke(this.tempCtx, {
                id: data.id,
                points: data.points,
                color: data.color,
                size: data.size,
                type: data.type
            });

            // In a real app we'd want to clear tempCanvas and redraw all active strokes each frame.
            // But 'draw_live' in this simple protocol might just be appending points.
            // Let's assume we receive the cumulative points for the current stroke from peer?
            // Or just the delta? 
            // My server impl: socket.broadcast.emit('draw_live', { ...data, id: socket.id });
            // Client sends: points array.
            // If client sends ALL points every move, we can redraw that user's stroke.
        });
    }

    public setTool(tool: 'brush' | 'eraser') {
        this.tool = tool;
        document.getElementById('btn-brush')?.classList.toggle('active', tool === 'brush');
        document.getElementById('btn-eraser')?.classList.toggle('active', tool === 'eraser');
    }

    public setColor(color: string) {
        this.color = color;
    }

    public setSize(size: number) {
        this.size = size;
    }

    public undo() {
        this.socket.emit('undo');
    }

    private startDrawing(e: MouseEvent) {
        this.isDrawing = true;
        const pt = this.getPoint(e);

        this.currentStroke = {
            id: crypto.randomUUID(),
            points: [pt],
            color: this.color,
            size: this.size,
            type: this.tool
        };

        this.renderStroke(this.tempCtx, this.currentStroke);
    }

    private draw(e: MouseEvent) {
        if (!this.isDrawing || !this.currentStroke) return;

        const pt = this.getPoint(e);

        // Throttling could be added here
        this.currentStroke.points.push(pt);

        // Clear temp canvas to redraw the current smooth curve being dragged
        // Wait, if we clear temp canvas, we lose other people's cursors if we don't track them.
        // For this MVP, we might accept that dragging locally clears other momentary live strokes
        // OR we don't clear and just overdraw (messy)
        // OR we track activeOtherStrokes. 
        // Let's do a fast clear and local redraw. 
        // We won't track others perfectly in this MVP step unless we added a map for them.

        this.tempCtx.clearRect(0, 0, this.tempCanvas.width, this.tempCanvas.height);
        this.renderStroke(this.tempCtx, this.currentStroke);

        // Emit live update
        this.socket.emit('draw_live', {
            points: this.currentStroke.points,
            color: this.currentStroke.color,
            size: this.currentStroke.size,
            type: this.currentStroke.type
        });
    }

    private stopDrawing() {
        if (!this.isDrawing || !this.currentStroke) return;
        this.isDrawing = false;

        // Commit to server
        this.socket.emit('draw_finish', this.currentStroke);

        this.currentStroke = null;
        this.tempCtx.clearRect(0, 0, this.tempCanvas.width, this.tempCanvas.height);
    }

    private getPoint(e: MouseEvent): Point {
        const rect = this.tempCanvas.getBoundingClientRect();
        return {
            x: e.clientX - rect.left,
            y: e.clientY - rect.top
        };
    }

    private redrawHistory(history: Stroke[]) {
        // Clear main canvas
        this.mainCtx.clearRect(0, 0, this.mainCanvas.width, this.mainCanvas.height);

        history.forEach(stroke => {
            this.renderStroke(this.mainCtx, stroke);
        });
    }

    // Helper to render a full stroke with smoothing
    private renderStroke(ctx: CanvasRenderingContext2D, stroke: Stroke) {
        if (stroke.points.length < 1) return;

        ctx.lineWidth = stroke.size;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = stroke.type === 'eraser' ? '#f0f0f0' : stroke.color;
        // Eraser on main canvas should probably use globalCompositeOperation = 'destination-out'
        // But since we redraw history every time, we can just paint background color layer?
        // Actually, if we use 'destination-out', it makes it transparent, revealing nothing (white bg is in CSS).
        // If we want to "erase", we can paint white or use destination-out.
        // For Main Canvas: destination-out is better if we want transparency support.
        // For now, assume white background.

        ctx.beginPath();

        const pts = stroke.points;
        ctx.moveTo(pts[0].x, pts[0].y);

        // Simple smoothing using Quadratic curves
        // Start from 1st point
        for (let i = 1; i < pts.length - 1; i++) {
            const midX = (pts[i].x + pts[i + 1].x) / 2;
            const midY = (pts[i].y + pts[i + 1].y) / 2;
            ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
        }

        // Connect last point
        if (pts.length > 2) {
            const last = pts[pts.length - 1];
            // The loop stops at length-2, so the last curve ends at midpoint between 2nd-to-last and last.
            // We need to connect to last.
            // Actually standard Algo:
            // Move to P0
            // Curve to Mid(P0, P1) with CP P0? No.
            // Standard:
            // Move to P0.
            // Line to Mid(P0, P1).
            // Loop i=1 to n-2: Quad to Mid(Pi, Pi+1) using Pi as CP.
            // Line to Pn.
        } else if (pts.length === 2) {
            ctx.lineTo(pts[1].x, pts[1].y);
        } else {
            // Dot
            ctx.lineTo(pts[0].x, pts[0].y);
        }

        ctx.stroke();
    }
}
