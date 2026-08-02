import { useState, useCallback, useRef } from 'react';
import axios from 'axios';

export function useSemanticSearch() {
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [expandedTerms, setExpandedTerms] = useState([]);
  const [searchMethod, setSearchMethod] = useState(null);
  const abortRef = useRef(null);

  const search = useCallback(async (query, options = {}) => {
    if (!query?.trim() || query.trim().length < 2) return;

    // Cancel any in-flight request
    if (abortRef.current) abortRef.current.abort();
    abortRef.current = new AbortController();

    setLoading(true);
    setError(null);
    setResults(null);

    try {
      const token = localStorage.getItem('token');
      const res = await axios.post(
        '/api/ai/semantic-search',
        {
          query: query.trim(),
          limit: options.limit || 12,
          filters: options.filters || null,
        },
        {
          headers: { Authorization: `Bearer ${token}` },
          signal: abortRef.current.signal,
        }
      );

      setResults(res.data.results || []);
      setExpandedTerms(res.data.expanded_terms || []);
      setSearchMethod(res.data.search_method || 'unknown');
    } catch (err) {
      if (err.name === 'CanceledError' || err.code === 'ERR_CANCELED') return;
      console.error('[useSemanticSearch] Error:', err);
      setError(err.response?.data?.error || err.message || 'Search failed.');
    } finally {
      setLoading(false);
    }
  }, []);

  const clearResults = useCallback(() => {
    setResults(null);
    setExpandedTerms([]);
    setError(null);
  }, []);

  return {
    results,
    loading,
    error,
    expandedTerms,
    searchMethod,
    search,
    clearResults,
  };
}
