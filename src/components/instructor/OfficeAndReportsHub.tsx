import React, { useEffect, useState } from 'react';
import { BarChart3, ClipboardCheck } from 'lucide-react';
import { useInstructor } from '../../store/InstructorContext';
import { SegmentedTabs } from '../common/UiChrome';
import { BillingSyncView } from './BillingSyncView';
import { EfficiencyReportView } from './EfficiencyReportView';

export type OfficeHubSubTab = 'billing' | 'reports';

interface OfficeAndReportsHubProps {
  initialSubTab?: OfficeHubSubTab;
}

/**
 * Consolidated Office & Analytics hub joining Abrechnungs-Abgleich and Economy/KPI reports.
 */
export const OfficeAndReportsHub: React.FC<OfficeAndReportsHubProps> = ({
  initialSubTab = 'billing',
}) => {
  const { workspace } = useInstructor();
  const [subTab, setSubTab] = useState<OfficeHubSubTab>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const openBilling = workspace?.openBillingSyncCount ?? 0;

  return (
    <div className="space-y-5">
      <SegmentedTabs
        value={subTab}
        onChange={setSubTab}
        items={[
          {
            id: 'billing',
            label: 'Abrechnungs-Abgleich',
            icon: <ClipboardCheck className="h-4 w-4" />,
            badge: openBilling > 0 ? `${openBilling} offen` : undefined,
            tone: 'emerald',
          },
          {
            id: 'reports',
            label: 'Wirtschaftlichkeit & Controlling',
            icon: <BarChart3 className="h-4 w-4" />,
            tone: 'sky',
          },
        ]}
      />

      {subTab === 'billing' && <BillingSyncView />}
      {subTab === 'reports' && <EfficiencyReportView />}
    </div>
  );
};
