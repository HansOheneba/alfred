import { useState } from 'react';
import { View } from 'react-native';

import { AutomationSetup } from '@/components/automation/setup';
import { AutomationCard } from '@/components/dashboard/automation-card';
import { FirstSteps } from '@/components/dashboard/first-steps';
import { MonthHero } from '@/components/dashboard/month-hero';
import { PaymentLine } from '@/components/dashboard/payment-line';
import { WhereItWent } from '@/components/dashboard/where-it-went';
import { HomeMilestones } from '@/components/milestones/home-milestones';
import { MonthSwitcher, SectionHead } from '@/components/money/parts';
import { MoneyScroll } from '@/components/money/screen';
import { firstSteps, paymentAmount } from '@/lib/dashboard-view';
import { milestonesOf } from '@/lib/milestones-view';
import { useOverview } from '@/lib/overview';
import { firstDashboardMonth, recentPayments, rowTitle, shiftMonth, type Overview } from '@/lib/overview-view';

const LATEST = 5;

export default function DashboardScreen() {
  const { load, refresh } = useOverview();
  const [picked, setMonth] = useState<string | null>(null);
  const steps = load.status === 'ready' ? firstSteps(load.overview) : null;
  const monthOf = (overview: Overview) => (steps ? null : picked) ?? overview.today.slice(0, 7);
  return (
    <MoneyScroll
      title={steps ? 'Get Started' : 'Dashboard'}
      load={load}
      refresh={refresh}
      right={(overview) =>
        steps ? null : (
          <MonthSwitcher
            month={monthOf(overview)}
            first={firstDashboardMonth(overview)}
            last={overview.today.slice(0, 7)}
            onChange={(by) => setMonth(shiftMonth(monthOf(overview), by))}
          />
        )
      }>
      {(overview) => <Month overview={overview} month={monthOf(overview)} />}
    </MoneyScroll>
  );
}

function Month({ overview, month }: { overview: Overview; month: string }) {
  const [settingUp, setSettingUp] = useState(false);
  const steps = firstSteps(overview);
  const milestones = milestonesOf(overview);
  const latest = recentPayments(overview).slice(0, LATEST);
  return (
    <>
      {steps ? <FirstSteps steps={steps} /> : null}
      <MonthHero overview={overview} month={month} />
      <AutomationCard covered={settingUp} onSetUp={() => setSettingUp(true)} />
      <AutomationSetup open={settingUp} onClose={() => setSettingUp(false)} />
      {milestones ? <HomeMilestones home={milestones} card={!steps} covered={settingUp} /> : null}
      <WhereItWent overview={overview} month={month} starting={!!steps} />
      {latest.length ? (
        <View>
          <SectionHead title="Latest payments" />
          {latest.map((row) => (
            <PaymentLine
              key={row.id}
              category={row.category}
              type={row.type}
              title={rowTitle(row)}
              subtitle={row.type === 'income' ? 'Money in' : row.category || 'No category yet'}
              amount={paymentAmount(row.type, row.minor, row.currency)}
            />
          ))}
        </View>
      ) : null}
    </>
  );
}
