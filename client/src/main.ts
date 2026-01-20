// HTML structure is in index.html, just init logic here
import './style.css';
import { socket } from './socket';
import { CanvasManager } from './CanvasManager';

// Initialize Canvas Manager
new CanvasManager(socket);

