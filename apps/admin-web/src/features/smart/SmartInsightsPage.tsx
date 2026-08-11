import { useQuery } from '@tanstack/react-query';

import { useAdminSession } from '../../auth/session-store';
import { MetricCard } from '../../components/MetricCard';
import { PageHeader } from '../../components/PageHeader';
import { ErrorState, LoadingState } from '../../components/States';
import { adminRequest } from '../../services/api';

export interface SmartInsights {
  assistantProvider: 'disabled' | 'mock';
  averagePredictionErrorSeconds: number | null;
  averageRankingLatencyMs: number | null;
  confidence: { high: number; low: number; medium: number };
  fallbackRate: number;
  predictionCount: number;
  recommendationCount: number;
  selectionRate: number;
}

export function SmartInsightsPage() {
  const tenantId = useAdminSession((state) => state.session?.membership.tenantId ?? '');
  const query = useQuery({
    queryFn: () => adminRequest<SmartInsights>('/v1/admin/smart-insights'),
    queryKey: ['admin', tenantId, 'smart-insights'],
    refetchInterval: 60_000,
  });
  if (query.isPending) return <LoadingState />;
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />;
  const data = query.data;
  return (
    <div className="page">
      <PageHeader
        eyebrow="Fase 9"
        subtitle="Indicadores agregados e sem prompts, rotas ou identificadores de usuários."
        title="Recursos inteligentes"
      />
      <section aria-label="Indicadores inteligentes" className="metric-grid">
        <MetricCard icon="★" label="Recomendações" value={data.recommendationCount} />
        <MetricCard icon="✓" label="Taxa de seleção" value={`${(data.selectionRate * 100).toFixed(1)}%`} />
        <MetricCard icon="↪" label="Fallbacks" value={`${(data.fallbackRate * 100).toFixed(1)}%`} />
        <MetricCard icon="≈" label="Previsões" value={data.predictionCount} />
        <MetricCard icon="ms" label="Latência média" value={data.averageRankingLatencyMs === null ? 'Sem dados' : `${data.averageRankingLatencyMs} ms`} />
        <MetricCard icon="AI" label="Provedor" value={data.assistantProvider} hint="Sem provedor externo nesta fase" />
      </section>
      <section className="panel">
        <h2>Confiança das previsões</h2>
        <p>Alta: {data.confidence.high} · Média: {data.confidence.medium} · Baixa: {data.confidence.low}</p>
        <p>Erro médio de duração: {data.averagePredictionErrorSeconds === null ? 'ainda não reconciliado' : `${data.averagePredictionErrorSeconds} segundos`}.</p>
      </section>
    </div>
  );
}
