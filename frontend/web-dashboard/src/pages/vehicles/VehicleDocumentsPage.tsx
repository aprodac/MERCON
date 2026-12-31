import { useParams, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Building2, ChevronDown, RefreshCw, Download } from 'lucide-react';
import { toast } from 'sonner';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { vehicleService } from '@/services/vehicleService';
import OwnerFolderDetail from '@/components/documents/OwnerFolderDetail';
import { Button } from '@/components/ui/button';

export default function VehicleDocumentsPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const { data: vehicle } = useQuery({
    // Lookup shape: this page shows a plate number — see the driver equivalent.
    queryKey: ['vehicle', id, 'lookup'],
    queryFn: () => vehicleService.getById(id!, { lookup: true }),
    enabled: !!id,
  });

  const plateOrRef = vehicle?.plate_number || vehicle?.ref_id || 'Vehicle';

  return (
    <DashboardLayout
      active="Vehicles"
      title={`Vehicle Documents: ${plateOrRef}`}
    >
      <div className="px-4 sm:px-6 pb-10 max-w-[1600px] mx-auto space-y-6">
        
        {vehicle && (
          <div className="flex items-center gap-3 text-xs font-semibold text-slate-500">
            <span className="flex items-center gap-1">
              Capacity: <strong className="text-slate-800 dark:text-slate-200 font-mono">{(vehicle.capacity_kg ? vehicle.capacity_kg / 1000 : 24).toFixed(0)} Ton</strong>
            </span>
            <span>•</span>
            <span className="flex items-center gap-1">
              Driver: <strong className="text-slate-800 dark:text-slate-200">
                {(() => {
                  const assignedDriver = vehicle.assignedDriver || (vehicle as any).driver;
                  return assignedDriver ? `${assignedDriver.first_name || ''} ${assignedDriver.last_name || ''}`.trim() : 'Unassigned';
                })()}
              </strong>
            </span>
          </div>
        )}

        {id && <OwnerFolderDetail ownerType="Vehicle" ownerId={id} />}
      </div>
    </DashboardLayout>
  );
}
