import { app } from 'electron';

export const isDev = (): boolean => !app.isPackaged;
