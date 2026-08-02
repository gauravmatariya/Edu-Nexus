import { useState, useCallback, useEffect } from 'react';
import axios from 'axios';
import { useIntelligence } from '../contexts/IntelligenceContext';

export function useAIContext(viewName, documentCategory = null) {
  const { workspaceState } = useIntelligence();
  const [recommendations, setRecommendations] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const fetchRecommendations = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = localStorage.getItem('token');
      const params = new URLSearchParams({
        view: viewName || '',
      });
      
      if (workspaceState?.module_id) params.append('moduleId', workspaceState.module_id);
      if (workspaceState?.form_id) params.append('formId', workspaceState.form_id);
      if (workspaceState?.section_id) params.append('sectionId', workspaceState.section_id);
      if (documentCategory) params.append('docCategory', documentCategory);

      const res = await axios.get(`/api/ai/recommendations?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      
      if (res.data?.recommendations) {
        setRecommendations(res.data.recommendations);
      }
    } catch (err) {
      console.error('[useAIContext] Error fetching recommendations:', err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [viewName, documentCategory, workspaceState]);

  // Fetch automatically on mount or context change, debounce slightly if needed
  useEffect(() => {
    fetchRecommendations();
  }, [fetchRecommendations]);

  return {
    recommendations,
    loading,
    error,
    refreshRecommendations: fetchRecommendations
  };
}
