import React, { useEffect, useState } from 'react';
import { Building2, CarFront, MapPin } from 'lucide-react';
import { useInstructor } from '../../store/InstructorContext';
import { SegmentedTabs } from '../common/UiChrome';
import { BranchesView } from './BranchesView';
import { ScheduleRulesView } from './ScheduleRulesView';
import { VehicleLiveLocationsPanel } from './VehicleLiveLocationsPanel';

export type FleetHubSubTab = 'fleet' | 'branches' | 'locations';

interface FleetAndLocationsHubProps {
  initialSubTab?: FleetHubSubTab;
}

/**
 * Consolidated workspace view combining Fleet & Blockers, School Branches, and
 * Live Vehicle Locations into one uncluttered 3-tab hub.
 */
export const FleetAndLocationsHub: React.FC<FleetAndLocationsHubProps> = ({
  initialSubTab = 'fleet',
}) => {
  const { workspace } = useInstructor();
  const [subTab, setSubTab] = useState<FleetHubSubTab>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const activeVehicles = workspace?.vehicles.filter((v) => v.isActive).length ?? 0;
  const activeBranches = workspace?.branches.filter((b) => b.isActive).length ?? 0;

  return (
    <div className="space-y-5">
      <SegmentedTabs
        value={subTab}
        onChange={setSubTab}
        items={[
          {
            id: 'fleet',
            label: 'Fuhrpark & Blocker',
            icon: <CarFront className="h-4 w-4" />,
            badge: activeVehicles,
            tone: 'emerald',
          },
          {
            id: 'branches',
            label: 'Filialen & Treffpunkte',
            icon: <Building2 className="h-4 w-4" />,
            badge: activeBranches,
            tone: 'sky',
          },
          {
            id: 'locations',
            label: 'Live-Standorte („Wo steht das Auto?“)',
            icon: <MapPin className="h-4 w-4" />,
            tone: 'teal',
          },
        ]}
      />

      {subTab === 'fleet' && <ScheduleRulesView embeddedMode="fleet_only" />}
      {subTab === 'branches' && <BranchesView />}
      {subTab === 'locations' && <VehicleLiveLocationsPanel mode="panel" />}
    </div>
  );
};
