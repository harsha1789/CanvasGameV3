/**
 * SSE Routes — Server-Sent Events for real-time progress updates.
 */

import { Router, Request, Response } from 'express';
import { EventEmitter } from 'events';
import { DashboardEvent } from '../types/dashboard-types';

// Shared event emitter — services emit events here, SSE route forwards to clients
export const progressEmitter = new EventEmitter();
progressEmitter.setMaxListeners(50);

const router = Router();

router.get('/events', (req: Request, res: Response) => {
  // Disable response buffering at every layer (nginx, compression middleware, proxies)
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
    'Access-Control-Allow-Origin': '*',
  });
  res.flushHeaders();

  // Helper: write + flush so port-forwarding proxies deliver immediately
  const sendSSE = (data: string) => {
    res.write(data);
    if (typeof (res as any).flush === 'function') (res as any).flush();
  };

  // Send initial connected event
  sendSSE(`event: connected\ndata: ${JSON.stringify({ timestamp: Date.now() })}\n\n`);

  const onEvent = (event: DashboardEvent) => {
    sendSSE(`event: ${event.type}\ndata: ${JSON.stringify(event.payload)}\n\n`);
  };

  progressEmitter.on('progress', onEvent);

  // Keep-alive ping every 15 seconds (shorter interval for proxy compatibility)
  const keepAlive = setInterval(() => {
    sendSSE(`:ping\n\n`);
  }, 15000);

  req.on('close', () => {
    progressEmitter.off('progress', onEvent);
    clearInterval(keepAlive);
  });
});

export { router as sseRouter };
