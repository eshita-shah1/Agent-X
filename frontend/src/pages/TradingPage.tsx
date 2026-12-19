import { DEMO } from '@/demo/mode';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageFooter } from '@/components/layout/PageFooter';
import { Badge } from '@/components/ui/badge';
import { QueryStateWrapper } from '@/components/shared/QueryStateWrapper';
import { CandlestickChart } from '@/components/charts/CandlestickChart';
import { OrderTicket } from '@/components/trading/OrderTicket';
import { PositionsPanel } from '@/components/trading/PositionsPanel';
import { errorText } from '@/lib/api';
import { useFormat } from '@/hooks/useFormat';
import { useQuotes, useSelectedQuote } from '@/hooks/useTrading';

export function TradingPage() {
  const format = useFormat();
  const board = useQuotes();
  const { quote } = useSelectedQuote();

  return (
    <div className="space-y-4">
      <PageHeader
        title={quote ? `${quote.symbol} · ${quote.name ?? 'NSE'}` : 'Trading'}
        subtitle={
          quote
            ? `NSE · Open ${format.price(quote.open)} · High ${format.price(quote.high)} · Low ${format.price(quote.low)} · Prev close ${format.price(quote.previous_close)}`
            : DEMO ? 'Simulated orders on historical market data.' : 'Simulated orders on delayed market data.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            {board.data && (
              <Badge variant={board.data.market_open ? 'positive' : 'default'} className="h-8 px-3 text-[11px]">
                {board.data.market_open ? 'Market open' : 'Market closed'}
              </Badge>
            )}
            <Badge variant="slate" className="h-8 px-3 text-[11px] font-semibold tracking-wider">
              PAPER ACCOUNT
            </Badge>
          </div>
        }
      />

      <QueryStateWrapper
        isLoading={board.isLoading}
        isError={board.isError && !board.data}
        errorMessage={errorText(board.error)}
        onRetry={() => board.refetch()}
        isEmpty={board.data?.quotes.length === 0}
        emptyTitle="No instruments available"
        emptyDescription="No instrument is enabled in the backend registry."
      >
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[1fr_365px]">
          <CandlestickChart height={435} />
          {quote && <OrderTicket quote={quote} />}
        </div>
      </QueryStateWrapper>

      <PositionsPanel />

      <PageFooter />
    </div>
  );
}
