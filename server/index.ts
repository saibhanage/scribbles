import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import { Stroke } from '../shared/types';

const app = express();
app.use(cors());

const httpServer = createServer(app);
const io = new Server(httpServer, {
    cors: {
        origin: "*", // Allow all origins for simplicity in this demo
        methods: ["GET", "POST"]
    }
});

const PORT = 3000;

// Source of Truth
let history: Stroke[] = [];

io.on('connection', (socket) => {
    console.log(`User connected: ${socket.id}`);

    // Send current history to new user
    socket.emit('history_update', history);

    // Handle live drawing (ephemeral, just broadcast to others)
    socket.on('draw_live', (data: { points: any[], color: string, size: number, type: 'brush' | 'eraser' }) => {
        socket.broadcast.emit('draw_live', { ...data, id: socket.id });
    });

    // Handle finished stroke (persistent, add to history)
    socket.on('draw_finish', (stroke: Stroke) => {
        history.push(stroke);
        io.emit('history_update', history);
    });

    // Handle Undo
    socket.on('undo', () => {
        if (history.length > 0) {
            history.pop();
            io.emit('history_update', history);
        }
    });

    socket.on('disconnect', () => {
        console.log(`User disconnected: ${socket.id}`);
    });
});

app.get('/', (req, res) => {
    res.send('Scribbles Server is running');
});

httpServer.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});
