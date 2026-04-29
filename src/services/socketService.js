export const initSocketHandlers = (io) => {
  io.on('connection', (socket) => {
    console.log('Client connected:', socket.id);

    // Join user room for personal notifications
    socket.on('join:user', (userId) => {
      socket.join(`user_${userId}`);
    });

    // Join order room for real-time tracking
    socket.on('join:order', (orderId) => {
      socket.join(`order_${orderId}`);
    });

    // Admin joins admin room
    socket.on('join:admin', () => {
      socket.join('admin');
    });

    socket.on('disconnect', () => {
      console.log('Client disconnected:', socket.id);
    });
  });
};
