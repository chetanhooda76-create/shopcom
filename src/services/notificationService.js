import { Notification } from '../models/index.js';

export const createNotification = async (userId, data) => {
  try {
    const notification = await Notification.create({ user: userId, ...data });
    return notification;
  } catch (error) {
    console.error('Notification error:', error);
  }
};
