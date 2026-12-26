import React from 'react';
import { Loader2 } from 'lucide-react';
import Questionnaire from '../../ai-creations/Questionnaire';
import QuestionnaireTest from '../../ai-creations/QuestionnaireTest';
import VraiOuFaux from '../../ai-creations/VraiOuFaux';
import VraiOuFauxTest from '../../ai-creations/VraiOuFauxTest';
import Resume from '../../ai-creations/Resume';
import CarteMemoire from '../../ai-creations/CarteMemoire';
import PdfCreation from '../../ai-creations/Pdf';
import Infographie from '../../ai-creations/Infographie';
import ExercicesEcrits from '../../ai-creations/ExercicesEcrits';
import DevoirComplet from '../../ai-creations/DevoirComplet';

const CarteMentale = React.lazy(() => import('../../ai-creations/CarteMentale'));
const CarteMentaleConceptuelle = React.lazy(() => import('../../ai-creations/CarteMentaleConceptuelle'));

const DiagramLoadingFallback: React.FC = () => (
  <div className="w-full h-full min-h-[360px] flex flex-col items-center justify-center gap-3 bg-[#0D1017] text-slate-300 p-6">
    <Loader2 className="w-6 h-6 animate-spin text-orange-500" />
    <span className="text-xs font-medium tracking-wide">Chargement du moteur interactif…</span>
  </div>
);

interface AiPedagogyRendererProps {
  type: string;
  data: any;
  title?: string;
  sourceFileName?: string;
}

export function AiPedagogyRenderer({ type, data, title, sourceFileName }: AiPedagogyRendererProps) {
  const normType = (type || '').toLowerCase().replace(/_/g, '-');

  const isGenerating = Boolean(
    data?.status === 'generating' ||
    data?.status === 'queued' ||
    data?.content?.status === 'generating' ||
    data?.content?.status === 'queued'
  );

  if (isGenerating) {
    const isQueued = data?.status === 'queued' || data?.content?.status === 'queued';
    const rawProgressText = String(data?.progressText || data?.content?.progressText || '')
      .replace(/^Étape\s*\d+\/\d+\s*[•·\-]\s*/i, '')
      .trim();
    return (
      <div className="w-full h-full flex items-center justify-center p-6 bg-white dark:bg-[#0D1017]">
        <div className="w-full max-w-md space-y-4">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {isQueued ? 'En file d’attente' : 'Génération en cours'}
            </span>
            <Loader2 className="w-4 h-4 animate-spin text-zinc-900 dark:text-zinc-100" />
          </div>
          {title && (
            <h3 className="text-base sm:text-lg font-semibold tracking-tight text-zinc-950 dark:text-white leading-snug">
              {title}
            </h3>
          )}
          <div className="w-full h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
            <div className="h-full w-1/2 rounded-full bg-zinc-950 dark:bg-white animate-pulse" />
          </div>
          <p className="text-xs sm:text-[13px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
            {rawProgressText || 'Préparation de votre support en cours…'}
          </p>
        </div>
      </div>
    );
  }

  const renderComponent = () => {
    switch (normType) {
      case 'questionnaire':
      case 'quiz':
      case 'qcm':
        return <Questionnaire data={data} />;
      case 'questionnaire-test':
        return <QuestionnaireTest data={data} title={title} />;
      case 'vrai-ou-faux':
      case 'vrai-faux':
        return <VraiOuFaux data={data} />;
      case 'vrai-ou-faux-test':
        return <VraiOuFauxTest data={data} />;
      case 'resume':
      case 'summary':
        return <Resume data={data} title={title} sourceFileName={sourceFileName} />;
      case 'carte-mentale':
      case 'mindmap':
        return <CarteMentale data={data} title={title} />;
      case 'carte-mentale-2':
      case 'carte-mentale-conceptuelle':
      case 'mindmap2':
        return <CarteMentaleConceptuelle data={data} title={title} />;
      case 'carte-memoire':
      case 'flashcards':
        return <CarteMemoire data={data} />;
      case 'pdf':
      case 'document':
        return <PdfCreation data={data} title={title} />;
      case 'infographie':
      case 'infographic':
      case 'infographie-image':
        return <Infographie data={data} title={title} />;
      case 'exercices-ecrits':
      case 'exercices':
        return <ExercicesEcrits data={data} title={title} />;
      case 'devoir-complet':
      case 'devoir':
        return <DevoirComplet data={data} title={title} />;
      default:
        return <Resume data={data} title={title} sourceFileName={sourceFileName} />;
    }
  };

  return (
    <div className="w-full h-full overflow-y-auto custom-scrollbar">
      <React.Suspense fallback={<DiagramLoadingFallback />}>
        {renderComponent()}
      </React.Suspense>
    </div>
  );
}
export default AiPedagogyRenderer;
