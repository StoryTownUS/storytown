/* Dev-only throwaway projects (the canvas speed test film, `src/app/dev/speed-test/`) carry an id that
   starts with this marker. Such a project is NEVER cloud-synced (row, restore points, media) and so never
   reaches the server's plan-limit count. A real project id is a random UUID — it can't start with it by
   accident in practice (1 in 4 billion), and the marker is a valid UUID prefix so every id check holds. */
export const DEV_LOCAL_ID_PREFIX = '5eed7e57-';
export const isDevLocalProject = (projectId?: string | null): boolean => !!projectId && projectId.startsWith(DEV_LOCAL_ID_PREFIX);
