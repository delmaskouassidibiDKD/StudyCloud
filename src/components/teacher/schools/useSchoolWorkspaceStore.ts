/**
 * StudyCloud — Store partagé des Espaces École NoteFlow
 * Permet à la barre latérale unique MaintPro et à toutes les vues École de partager
 * le même état temps réel (école active, workspace, rafraîchissement, création d'école)
 * sans double requête ni double barre latérale.
 */

import { useCallback, useEffect, useState } from 'react';
import {
  listMySchoolSpaces,
  fetchSchoolWorkspace,
  type SchoolSpaceSummary,
  type SchoolWorkspaceResponse,
} from '../../../services/noteflowSchoolsApi';

const LAST_SCHOOL_KEY = 'studycloud_noteflow_active_school_id';

export interface SchoolWorkspaceStore {
  schools: SchoolSpaceSummary[];
  selectedSchoolId: string | null;
  workspace: SchoolWorkspaceResponse | null;
  loadingSchools: boolean;
  loadingWorkspace: boolean;
  error: string | null;
  selectSchool: (schoolId: string) => void;
  refreshSchools: (selectAfterId?: string) => Promise<void>;
  refreshWorkspace: () => Promise<void>;
}

export function useSchoolWorkspaceStore(enabled: boolean): SchoolWorkspaceStore {
  const [schools, setSchools] = useState<SchoolSpaceSummary[]>([]);
  const [selectedSchoolId, setSelectedSchoolId] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(LAST_SCHOOL_KEY) || null;
    } catch {
      return null;
    }
  });
  const [workspace, setWorkspace] = useState<SchoolWorkspaceResponse | null>(null);
  const [loadingSchools, setLoadingSchools] = useState(false);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectSchool = useCallback((id: string) => {
    setSelectedSchoolId(id);
    try {
      window.localStorage.setItem(LAST_SCHOOL_KEY, id);
    } catch {}
  }, []);

  const loadWorkspace = useCallback(async (schoolId: string) => {
    if (!schoolId) {
      setWorkspace(null);
      return;
    }
    setLoadingWorkspace(true);
    setError(null);
    try {
      const ws = await fetchSchoolWorkspace(schoolId);
      setWorkspace(ws);
    } catch (e: any) {
      setError(e?.message || "Impossible de charger l'espace établissement.");
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  const refreshSchools = useCallback(
    async (selectAfterId?: string) => {
      setLoadingSchools(true);
      setError(null);
      try {
        const list = await listMySchoolSpaces();
        setSchools(list);
        if (list.length === 0) {
          setSelectedSchoolId(null);
          setWorkspace(null);
          return;
        }
        const preferred =
          (selectAfterId && list.find((s) => s.id === selectAfterId)?.id) ||
          (selectedSchoolId && list.find((s) => s.id === selectedSchoolId)?.id) ||
          list[0].id;
        setSelectedSchoolId(preferred);
        try {
          window.localStorage.setItem(LAST_SCHOOL_KEY, preferred);
        } catch {}
        await loadWorkspace(preferred);
      } catch (e: any) {
        setError(e?.message || 'Impossible de charger vos établissements.');
      } finally {
        setLoadingSchools(false);
      }
    },
    [selectedSchoolId, loadWorkspace]
  );

  const refreshWorkspace = useCallback(async () => {
    if (selectedSchoolId) {
      await loadWorkspace(selectedSchoolId);
    } else {
      await refreshSchools();
    }
  }, [selectedSchoolId, loadWorkspace, refreshSchools]);

  // Charger une fois dès qu'on passe en mode École (ou si la liste est vide)
  useEffect(() => {
    if (!enabled) return;
    if (schools.length === 0 && !loadingSchools) {
      refreshSchools();
    }
  }, [enabled]);

  // Recharger le workspace si l'école sélectionnée change
  useEffect(() => {
    if (!enabled || !selectedSchoolId) return;
    if (workspace?.school?.id === selectedSchoolId) return;
    loadWorkspace(selectedSchoolId);
  }, [enabled, selectedSchoolId, workspace?.school?.id, loadWorkspace]);

  return {
    schools,
    selectedSchoolId,
    workspace,
    loadingSchools,
    loadingWorkspace,
    error,
    selectSchool,
    refreshSchools,
    refreshWorkspace,
  };
}
