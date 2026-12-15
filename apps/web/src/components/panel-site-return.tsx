import { ArrowLeft } from 'lucide-react';
import { Link } from 'wouter';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

const label = 'Siteye Dön';

/**
 * Bottom-of-sidebar link back to the public site, shared by every panel shell
 * (user, agent, developer, admin). It is a plain in-app link, so the session
 * stays and the global unsaved-changes guard still intercepts it.
 */
export function PanelSiteReturn({ compact, onNavigate }: { compact: boolean; onNavigate?: () => void }) {
  const link = (
    <Link
      href="/"
      className={`flex h-11 items-center gap-3 rounded-xl border-l-[3px] border-transparent px-3 text-sm font-semibold text-[#1F2933] hover:bg-[#f4f3ed] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${compact ? 'justify-center px-0' : ''}`}
      title={compact ? label : undefined}
      data-testid="link-panel-site-return"
      onClick={onNavigate}
    >
      <ArrowLeft size={18} aria-hidden />
      {compact ? <span className="sr-only">{label}</span> : <span className="truncate">{label}</span>}
    </Link>
  );

  return (
    <div className="mt-auto shrink-0 border-t border-[#e4e1d4] pt-3">
      {compact ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="block">{link}</span>
          </TooltipTrigger>
          <TooltipContent side="right">{label}</TooltipContent>
        </Tooltip>
      ) : link}
    </div>
  );
}
