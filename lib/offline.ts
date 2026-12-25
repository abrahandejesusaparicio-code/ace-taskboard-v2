/** Whether a failure to save or read was the connection's. */
export const isOffline = (message: string | null) => message != null && /fetch|network|load failed|connection/i.test(message);
