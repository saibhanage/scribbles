import { io, Socket } from 'socket.io-client';

// Connect to the server
// Assuming server runs on the same host but port 3000
const URL = 'http://localhost:3000';

export const socket: Socket = io(URL);

socket.on('connect', () => {
    console.log('Connected to server with ID:', socket.id);
});
