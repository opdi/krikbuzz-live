import { useEffect, useRef } from 'react';
import { apiClient } from '../api/client.js';
import { useMatchStore } from '../store/useMatchStore.js';
import { createMatchSyncController } from './matchSync.js';

export function useMatchSocket() {
  const controllerRef = useRef(null);

  useEffect(() => {
    const controller = createMatchSyncController({
      store: useMatchStore,
      api: apiClient,
    });
    controllerRef.current = controller;
    controller.initialize();

    return () => {
      controller.dispose();
      controllerRef.current = null;
    };
  }, []);

  function switchMatch(matchId) {
    return controllerRef.current?.switchMatch(matchId);
  }

  return { switchMatch };
}
