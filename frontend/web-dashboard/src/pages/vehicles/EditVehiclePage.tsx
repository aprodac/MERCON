import { normalizeSaudiPlate } from '@mercon/shared-types';
import { isTruckYear } from '@mercon/shared-types';
import TruckModelFields from '@/components/fleet/TruckModelFields';
import { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Truck,
  RotateCcw,
  Plus,
  CheckCircle2,
  Package,
  Radio,
  Layers,
  Container,
  Flame,
  ThermometerSnowflake,
  Box,
  AlertCircle,
  UserRound,
  UploadCloud,
  FileText,
  X,
  Eye,
} from 'lucide-react';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { vehicleService, AssetType, AssetStatus } from '@/services/vehicleService';
import { driverService, Driver } from '@/services/driverService';
import VehiclePreviewModal from '@/components/fleet/VehiclePreviewModal';
import DriverPreviewModal from '@/components/drivers/DriverPreviewModal';
import { TruckAssignmentImpact } from '@/components/fleet/TruckAssignmentImpact';
import VehicleImageUploader from '@/components/ui/VehicleImageUploader';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Combobox } from '@/components/ui/combobox';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export interface VehicleDocumentFile {
  id: string;
  name: string;
  size: string;
  type: string;
}

export default function EditVehiclePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [error, setError] = useState<string | null>(null);
  const [hasTrailer, setHasTrailer] = useState(false);
  const [hasTailgate, setHasTailgate] = useState(false);
  const [files, setFiles] = useState<VehicleDocumentFile[]>([]);
  const [previewDriver, setPreviewDriver] = useState<Driver | null>(null);
  const [previewVehicle, setPreviewVehicle] = useState<any | null>(null);
  const [assignedDriverId, setAssignedDriverId] = useState<string>('unassigned');

  // Fetch available drivers
  const { data: driversRes } = useQuery({
    queryKey: ['drivers-lookup'],
    queryFn: () => driverService.getAll({ per_page: 200, mode: 'lookup' }),
  });

  const drivers = driversRes?.data || [];

  // Fetch vehicle details
  const { data: vehicle, isLoading, refetch } = useQuery({
    queryKey: ['vehicle', id],
    queryFn: () => vehicleService.getById(id!),
    enabled: !!id,
  });
  // The status the truck has now — set by trips and service orders, not by this form.
  const originalStatus = (vehicle?.status || 'Available') as AssetStatus;

  const [formData, setFormData] = useState({
    plate_number: '',
    asset_type: 'Flatbed' as AssetType,
    capacity_kg: '20000',
    model_name: '',
    model_year: '',
    trailer_number: '',
    trailer_type: 'Flatbed' as AssetType,
    trailer_capacity_kg: '',
    icces_device_id: '',
    status: 'Available' as AssetStatus,
    image_url: null as string | null,
  });

  useEffect(() => {
    if (vehicle) {
      const currentDriver = vehicle.assignedDriver || (vehicle as any).driver;
      setFormData({
        plate_number: vehicle.plate_number || '',
        asset_type: vehicle.asset_type || 'Flatbed',
        capacity_kg: vehicle.capacity_kg ? vehicle.capacity_kg.toString() : '20000',
        model_name: vehicle.model_name ?? '',
        model_year: vehicle.model_year ? String(vehicle.model_year) : '',
        trailer_number: vehicle.trailer_number || '',
        trailer_type: vehicle.trailer_type || 'Flatbed',
        trailer_capacity_kg: vehicle.trailer_capacity_kg ? vehicle.trailer_capacity_kg.toString() : '',
        icces_device_id: vehicle.icces_device_id || '',
        status: vehicle.status || 'Available',
        image_url: vehicle.image_url || null,
      });
      setHasTrailer(!!vehicle.trailer_number);
      setHasTailgate(!!vehicle.has_tailgate);
      setAssignedDriverId(currentDriver?.id || 'unassigned');
    }
  }, [vehicle]);

  const handleChange = (field: string, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const uploadedFiles = Array.from(e.target.files).map((f, i) => ({
        id: String(Date.now() + i),
        name: f.name,
        size: (f.size / 1024).toFixed(1) + ' KB',
        type: f.type || 'Document',
      }));
      setFiles((prev) => [...prev, ...uploadedFiles]);
    }
  };

  const removeFile = (id: string) => {
    setFiles((prev) => prev.filter((f) => f.id !== id));
  };

  const handleReset = () => {
    if (vehicle) {
      setFormData({
        plate_number: vehicle.plate_number || '',
        asset_type: vehicle.asset_type || 'Flatbed',
        capacity_kg: vehicle.capacity_kg ? vehicle.capacity_kg.toString() : '20000',
        model_name: vehicle.model_name ?? '',
        model_year: vehicle.model_year ? String(vehicle.model_year) : '',
        trailer_number: vehicle.trailer_number || '',
        trailer_type: vehicle.trailer_type || 'Flatbed',
        trailer_capacity_kg: vehicle.trailer_capacity_kg ? vehicle.trailer_capacity_kg.toString() : '',
        icces_device_id: vehicle.icces_device_id || '',
        status: vehicle.status || 'Available',
        image_url: vehicle.image_url || null,
      });
      setHasTrailer(!!vehicle.trailer_number);
      setHasTailgate(!!vehicle.has_tailgate);
      setFiles([]);
      setError(null);
      toast.info('Form reset to original values');
    }
  };

  const driverChanged = assignedDriverId !== ((vehicle?.assignedDriver || (vehicle as any)?.driver)?.id || 'unassigned');

  const [afterTrip, setAfterTrip] = useState<string | null>(null);
  const planned = vehicle?.planned_handover ?? null;
  const stopHandover = useMutation({
    mutationFn: (handoverId: string) => driverService.stopTruckHandover(handoverId),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['vehicle', id] }); toast.success('Handover stopped'); },
    onError: (err: any) => toast.error(err.response?.data?.error?.message || 'Could not stop the handover'),
  });

  const updateMutation = useMutation({
    mutationFn: async (payload: any) => {
      const updatedVehicle = await vehicleService.update(id!, payload);
      // One step through the assignment rule: the old driver and the new driver's old truck are
      // freed together (it used to be two calls whose failures were swallowed).
      if (driverChanged) {
        await driverService.applyTruckAssignment({
          vehicle_id: id!,
          driver_id: assignedDriverId === 'unassigned' ? null : assignedDriverId,
          ...(afterTrip ? { after_trip_id: afterTrip } : {}),
        });
      }
      return updatedVehicle;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vehicle', id] });
      queryClient.invalidateQueries({ queryKey: ['vehicles'] });
      queryClient.invalidateQueries({ queryKey: ['drivers'] });
      queryClient.invalidateQueries({ queryKey: ['drivers-lookup'] });
      toast.success(driverChanged && afterTrip ? 'Vehicle updated, the driver changes when the trip finishes' : driverChanged ? 'Vehicle and driver updated' : 'Vehicle updated successfully');
      navigate(`/vehicles/${id}`);
    },
    onError: (err: any) => {
      const msg = err.response?.data?.error?.message || err.message || 'Failed to update vehicle';
      setError(msg);
      toast.error(msg);
    },
  });

  // One rule for every plate in the app (shared with the API): "dra 6484" → "DRA-6484".
  const cleanSaudiPlate = (plate: string) => {
    const checked = normalizeSaudiPlate(plate);
    return checked.ok ? checked.plate : plate.trim().toUpperCase();
  };

  const validateSaudiPlate = (plate: string) => normalizeSaudiPlate(plate).ok;

  const tractorCap = Number(formData.capacity_kg) || 0;
  const trailerCap = hasTrailer ? (Number(formData.trailer_capacity_kg) || 0) : 0;
  const totalCapacity = tractorCap + trailerCap;

  const isPlateValid = validateSaudiPlate(formData.plate_number);
  const isTrailerValid = !hasTrailer || validateSaudiPlate(formData.trailer_number);

  const isFormValid = isPlateValid && tractorCap > 0 && tractorCap <= 60000 && isTrailerValid;

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    setError(null);

    if (!formData.plate_number.trim()) return setError('Plate number is required');
    if (!isPlateValid) return setError((normalizeSaudiPlate(formData.plate_number) as { reason?: string }).reason || 'Check the plate number, like DRA-6484.');
    if (formData.model_year && !isTruckYear(formData.model_year)) return setError('Enter the year as 4 digits, like 2019.');
    if (!formData.capacity_kg || tractorCap <= 0) return setError('Valid tractor capacity (kg) is required');
    if (tractorCap > 60000) return setError('Payload is in kilograms and can be at most 60,000 (e.g. 20000 for a 20-ton truck).');
    if (hasTrailer && !formData.trailer_number.trim()) return setError('Trailer plate number is required when trailer is attached');
    if (hasTrailer && !isTrailerValid) return setError('Invalid trailer plate number.');

    const payload: any = {
      plate_number: cleanSaudiPlate(formData.plate_number),
      asset_type: formData.asset_type,
      capacity_kg: tractorCap,
      model_name: formData.model_name.trim() || null,
      model_year: formData.model_year ? Number(formData.model_year) : null,
      // Only send a status when "in service" was switched; otherwise trips / service orders own it.
      ...(formData.status !== originalStatus ? { status: formData.status } : {}),
      icces_device_id: formData.icces_device_id || null,
      image_url: formData.image_url || null,
      trailer_number: hasTrailer && formData.trailer_number ? cleanSaudiPlate(formData.trailer_number) : null,
      trailer_type: hasTrailer ? formData.trailer_type : null,
      trailer_capacity_kg: hasTrailer && formData.trailer_capacity_kg ? Number(formData.trailer_capacity_kg) : null,
      has_tailgate: hasTailgate,
    };

    updateMutation.mutate(payload);
  };

  const getAssetIcon = (type: AssetType) => {
    switch (type) {
      case 'Reefer': return <ThermometerSnowflake className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />;
      case 'Tanker': return <Flame className="w-4 h-4 text-amber-600 dark:text-amber-400" />;
      case 'Box': return <Box className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />;
      case 'Flatbed':
      default: return <Container className="w-4 h-4 text-brand" />;
    }
  };

  if (isLoading) {
    return (
      <DashboardLayout active="Vehicles" title="Edit truck">
        <div className="p-12 flex flex-col items-center justify-center gap-3">
          <div className="h-8 w-8 border-2 border-brand border-t-transparent rounded-full animate-spin"></div>
          <p className="text-xs text-muted-foreground font-medium">Loading vehicle details...</p>
        </div>
      </DashboardLayout>
    );
  }

  const plateTitle = vehicle?.plate_number || 'Edit truck';

  // Completion Tracking
  const completionFields = [
    { label: 'Plate Number', filled: formData.plate_number.trim() !== '' },
    { label: 'Tractor Capacity', filled: tractorCap > 0 },
    { label: 'Trailer Config', filled: !hasTrailer || formData.trailer_number.trim() !== '' },
    { label: 'Telematics / GPS', filled: formData.icces_device_id.trim() !== '' },
  ];
  const filledCount = completionFields.filter(f => f.filled).length;
  const completionPct = Math.round((filledCount / completionFields.length) * 100);

  return (
    <DashboardLayout active="Vehicles" title={`Edit truck ${plateTitle}`}>
      <div className="px-3 sm:px-5 pb-4 space-y-3 animate-fade-in max-w-[1350px] mx-auto">
        
        {/* Slim Top Action Strip */}
        <div className="flex items-center justify-between gap-3 pb-2 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-400 font-bold border-none text-[11px] px-2 py-0.5">
              <Truck className="w-3 h-3 mr-1 inline text-amber-600" /> Edit truck
            </Badge>
            <span className="text-xs text-slate-400 font-mono font-medium hidden sm:inline">
              Plate: {plateTitle}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <Button 
              variant="outline" 
              size="sm" 
              onClick={() => vehicle && setPreviewVehicle(vehicle)}
              className="h-7 text-xs font-bold text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 px-2"
            >
              <Truck className="w-3.5 h-3.5 mr-1 text-indigo-600" /> Truck Profile
            </Button>
            <Button 
              variant="outline" 
              size="sm" 
              onClick={() => navigate(`/vehicles/${id}`)}
              className="h-7 text-xs text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 px-2"
            >
              <Eye className="w-3.5 h-3.5 mr-1" /> View Details
            </Button>
            <Button 
              variant="ghost" 
              size="sm" 
              onClick={handleReset}
              className="h-7 text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 px-2"
            >
              <RotateCcw className="w-3.5 h-3.5 mr-1" /> Reset
            </Button>
            <Button 
              variant="outline" 
              size="sm" 
              onClick={() => navigate('/vehicles')}
              className="h-7 text-xs font-medium border-slate-200 dark:border-slate-800 px-2.5"
            >
              Cancel
            </Button>
            <Button 
              size="sm" 
              onClick={handleSubmit}
              disabled={updateMutation.isPending || !isFormValid}
              className="h-7 text-xs bg-brand hover:bg-brand-hover text-white font-bold px-3 shadow-xs"
            >
              {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </div>

        {/* 2-Column High-Density Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          
          {/* Main Form Column (8 cols) */}
          <div className="lg:col-span-8 space-y-3">
            <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl shadow-2xs">
              <CardContent className="p-3.5 sm:p-4 space-y-3.5">

                {/* Section 1: Primary Asset Identifier & Profile Picture */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between pb-1 border-b border-slate-100 dark:border-slate-800">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <Truck className="w-3.5 h-3.5 text-brand" /> Truck
                    </h2>
                    <span className="text-[10px] text-slate-400 font-mono">* Required fields</span>
                  </div>

                  <VehicleImageUploader
                    value={formData.image_url}
                    onChange={(url) => handleChange('image_url', url || '')}
                    plateNumber={formData.plate_number}
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="space-y-1">
                      <Label htmlFor="plate_number" className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        Saudi License Plate <span className="text-rose-500">*</span>
                      </Label>
                      <Input
                        id="plate_number"
                        placeholder="e.g. ABC 1234"
                        value={formData.plate_number}
                        onChange={(e) => handleChange('plate_number', e.target.value.toUpperCase())}
                        className="h-8 text-xs font-mono font-bold uppercase"
                      />
                      {formData.plate_number.trim() !== '' && !isPlateValid && (
                        <p className="text-[10px] text-rose-500 font-semibold mt-0.5">
                          Please enter a valid plate number (e.g. DRA-6484 or 1234 ABC).
                        </p>
                      )}
                    </div>

                    <div className="space-y-1">
                      <Label htmlFor="asset_type" className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        Body type <span className="text-rose-500">*</span>
                      </Label>
                      <Select
                        value={formData.asset_type}
                        onValueChange={(val) => handleChange('asset_type', val as AssetType)}
                      >
                        <SelectTrigger id="asset_type" className="h-8 text-xs">
                          <SelectValue placeholder="Select class type..." />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Flatbed" className="text-xs">Flatbed Tractor Unit</SelectItem>
                          <SelectItem value="Reefer" className="text-xs">Reefer / Coldchain Unit</SelectItem>
                          <SelectItem value="Box" className="text-xs">Box Truck (Dry Van)</SelectItem>
                          <SelectItem value="Tanker" className="text-xs">Liquid Tanker Unit</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <TruckModelFields
                      model={formData.model_name}
                      year={formData.model_year}
                      onModel={(v) => handleChange('model_name', v)}
                      onYear={(v) => handleChange('model_year', v)}
                    />

                    <div className="space-y-1">
                      <Label htmlFor="status" className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        In service
                      </Label>
                      {/* Available / On trip / Maintenance come from trips and service orders;
                          setting them by hand made the truck's status drift. Only "out of service" is a choice. */}
                      <Select
                        value={formData.status === 'Inactive' ? 'Inactive' : 'InService'}
                        onValueChange={(val) =>
                          handleChange('status', (val === 'Inactive' ? 'Inactive' : originalStatus === 'Inactive' ? 'Available' : originalStatus) as AssetStatus)
                        }
                      >
                        <SelectTrigger id="status" className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="InService" className="text-xs">In service</SelectItem>
                          <SelectItem value="Inactive" className="text-xs">Out of service (sold or parked)</SelectItem>
                        </SelectContent>
                      </Select>
                      {formData.status !== 'Inactive' && (
                        <p className="text-[10px] text-slate-500">
                          Now {originalStatus === 'OnTrip' ? 'on a trip' : originalStatus === 'Maintenance' ? 'in the workshop' : 'available'} — set by its trips and service orders.
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <Label htmlFor="assigned_driver" className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                          <UserRound className="w-3.5 h-3.5 text-indigo-500" /> Assigned Driver
                        </Label>
                        {assignedDriverId !== 'unassigned' && (
                          <button
                            type="button"
                            onClick={() => {
                              const sel = drivers.find((d) => d.id === assignedDriverId) || vehicle?.assignedDriver;
                              if (sel) setPreviewDriver(sel);
                            }}
                            className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
                          >
                            <Eye className="w-3 h-3" /> View Driver Profile
                          </button>
                        )}
                      </div>
                      {/* Searchable — fleets have dozens of drivers (name, phone, driver ID or the truck they drive). */}
                      <Combobox
                        id="assigned_driver"
                        value={assignedDriverId}
                        onChange={(val) => setAssignedDriverId(val || 'unassigned')}
                        placeholder="Select assigned driver..."
                        searchPlaceholder="Search name, phone, ID or truck…"
                        emptyText="No driver matches."
                        triggerClassName="h-8 text-xs"
                        options={[
                          { value: 'unassigned', label: <span className="italic text-slate-400">Unassigned (No Driver)</span>, selectedLabel: 'Unassigned (No Driver)', keywords: 'unassigned none no driver' },
                          ...drivers.map((d) => {
                            // Who already drives another truck — picking them moves them off it.
                            const other = d.assignedVehicle && d.assignedVehicle.id !== id ? d.assignedVehicle.plate_number : null;
                            const name = `${d.first_name} ${d.last_name}`;
                            return {
                              value: d.id,
                              selectedLabel: name,
                              keywords: [name, d.phone_primary, d.ref_id, d.assignedVehicle?.plate_number].filter(Boolean).join(' '),
                              label: (
                                <span className="text-xs">
                                  {name} ({d.phone_primary || d.ref_id || 'No Phone'})
                                  {other ? <span className="text-amber-700 dark:text-amber-400"> · drives {other}</span> : d.assignedVehicle ? null : <span className="text-emerald-700 dark:text-emerald-400"> · no truck</span>}
                                </span>
                              ),
                            };
                          }),
                        ]}
                      />
                      <TruckAssignmentImpact
                        className="mt-2"
                        vehicleId={id ?? null}
                        driverId={assignedDriverId === 'unassigned' ? null : assignedDriverId}
                        changed={driverChanged}
                        afterTripId={afterTrip}
                        onAfterTrip={setAfterTrip}
                      />
                      {planned && !driverChanged && (
                        <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                          {planned.driver.name} takes over when {planned.after_trip.ref ?? 'the trip'} finishes
                          <button type="button" className="font-semibold text-rose-700 hover:underline dark:text-rose-400" disabled={stopHandover.isPending} onClick={() => stopHandover.mutate(planned.id)}>Stop</button>
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Section 2: Payload & Telematics */}
                <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <Package className="w-3.5 h-3.5 text-blue-500" /> Load & GPS tracker
                    </h2>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <Label htmlFor="capacity_kg" className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        Payload (kg) <span className="text-rose-500">*</span>
                      </Label>
                      <Input
                        id="capacity_kg"
                        type="number"
                        placeholder="e.g. 25000"
                        value={formData.capacity_kg}
                        onChange={(e) => handleChange('capacity_kg', e.target.value)}
                        className="h-8 text-xs font-mono font-semibold"
                      />
                    </div>

                    <div className="space-y-1">
                      <Label htmlFor="icces_device_id" className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        Saudi ICCES ID (GPS Tracker)
                      </Label>
                      <Input
                        id="icces_device_id"
                        placeholder="ICCES-9988-TRACK"
                        value={formData.icces_device_id}
                        onChange={(e) => handleChange('icces_device_id', e.target.value)}
                        className="h-8 text-xs font-mono"
                      />
                    </div>
                  </div>
                </div>

                {/* Section 3: Optional Trailer Configuration */}
                <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-purple-500" /> Trailer Unit Attachment
                    </h2>
                    <div className="flex items-center gap-4">
                      <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer" title="Customer messages say WITH TAILGATE when this truck is on the trip">
                        <input
                          type="checkbox"
                          checked={hasTailgate}
                          onChange={(e) => setHasTailgate(e.target.checked)}
                          className="rounded border-slate-300 text-brand focus:ring-brand accent-brand"
                        />
                        <span>Has tailgate</span>
                      </label>
                      <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={hasTrailer}
                          onChange={(e) => setHasTrailer(e.target.checked)}
                          className="rounded border-slate-300 text-brand focus:ring-brand accent-brand"
                        />
                        <span>Attach Trailer</span>
                      </label>
                    </div>
                  </div>

                  {hasTrailer && (
                    <div className="p-2.5 rounded-lg border border-purple-200 bg-purple-50/20 dark:bg-purple-950/20 dark:border-purple-900/40 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div className="space-y-1">
                        <Label htmlFor="trailer_number" className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          Trailer Plate No. <span className="text-rose-500">*</span>
                        </Label>
                        <Input
                          id="trailer_number"
                          placeholder="e.g. TRL-8899"
                          value={formData.trailer_number}
                          onChange={(e) => handleChange('trailer_number', e.target.value.toUpperCase())}
                          className="h-8 text-xs font-mono font-bold uppercase"
                        />
                        {formData.trailer_number.trim() !== '' && !isTrailerValid && (
                          <p className="text-[10px] text-rose-500 font-semibold mt-0.5">
                            Must be 1-4 digits followed by 3 letters (e.g. 1234 ABC).
                          </p>
                        )}
                      </div>

                      <div className="space-y-1">
                        <Label htmlFor="trailer_type" className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          Trailer Type
                        </Label>
                        <Select
                          value={formData.trailer_type}
                          onValueChange={(val) => handleChange('trailer_type', val as AssetType)}
                        >
                          <SelectTrigger id="trailer_type" className="h-8 text-xs">
                            <SelectValue placeholder="Trailer type..." />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="Flatbed" className="text-xs">Flatbed Trailer</SelectItem>
                            <SelectItem value="Reefer" className="text-xs">Reefer Trailer</SelectItem>
                            <SelectItem value="Box" className="text-xs">Box Trailer</SelectItem>
                            <SelectItem value="Tanker" className="text-xs">Tanker Trailer</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-1">
                        <Label htmlFor="trailer_capacity_kg" className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          Trailer Capacity (kg)
                        </Label>
                        <Input
                          id="trailer_capacity_kg"
                          type="number"
                          placeholder="e.g. 15000"
                          value={formData.trailer_capacity_kg}
                          onChange={(e) => handleChange('trailer_capacity_kg', e.target.value)}
                          className="h-8 text-xs font-mono"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Section 4: Vehicle Documents & Attachments */}
                <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-emerald-500" /> Vehicle Documents ({files.length})
                    </h2>
                    <span className="text-[10px] text-slate-400 font-medium">Istimara, Inspection (Fahs), Insurance</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                    <label className="sm:col-span-5 border border-dashed border-slate-300 dark:border-slate-700 hover:border-brand dark:hover:border-brand rounded-lg p-2.5 text-center cursor-pointer transition-colors bg-slate-50/50 dark:bg-slate-900/50 block">
                      <input type="file" multiple onChange={handleFileUpload} className="hidden" />
                      <UploadCloud className="w-4 h-4 mx-auto text-slate-400 mb-0.5" />
                      <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        Upload Documents
                      </p>
                      <p className="text-[9px] text-slate-400">PDF, PNG, JPG (Max 10MB)</p>
                    </label>

                    <div className="sm:col-span-7 space-y-1 max-h-[100px] overflow-y-auto pr-1">
                      {files.length === 0 ? (
                        <div className="p-2 border border-slate-100 dark:border-slate-800 rounded-md text-[10px] text-slate-400 italic text-center">
                          No vehicle documents attached yet
                        </div>
                      ) : (
                        files.map((file) => (
                          <div key={file.id} className="flex items-center justify-between p-1.5 px-2 bg-slate-100/70 dark:bg-slate-800/60 rounded-md border border-slate-200/60 dark:border-slate-700/60 text-xs">
                            <div className="flex items-center gap-2 min-w-0">
                              <FileText className="w-3.5 h-3.5 text-brand shrink-0" />
                              <span className="truncate text-[11px] font-medium text-slate-800 dark:text-slate-200">{file.name}</span>
                              <span className="text-[9px] text-slate-400 font-mono shrink-0">({file.size})</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeFile(file.id)}
                              className="text-slate-400 hover:text-rose-500 p-0.5 ml-1"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>

              </CardContent>
            </Card>

            {error && (
              <div className="p-2.5 bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 rounded-lg text-xs font-semibold border border-rose-200 dark:border-rose-800 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
          </div>

          {/* Right Sidebar Column (4 cols) */}
          <div className="lg:col-span-4 space-y-3 sticky top-2">
            <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-3.5 space-y-3 shadow-2xs">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">Summary</span>
                <Badge variant="outline" className="text-[10px] font-mono text-brand border-orange-200">
                  {completionPct}% Complete
                </Badge>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-orange-50 text-brand dark:bg-orange-950/40 flex items-center justify-center font-bold text-xs shrink-0 border border-orange-200 dark:border-orange-900/50 overflow-hidden">
                    {formData.image_url ? (
                      <img src={formData.image_url} alt={formData.plate_number} className="w-full h-full object-cover" />
                    ) : (
                      getAssetIcon(formData.asset_type)
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100 truncate">
                      {formData.plate_number || 'ABC 1234'}
                    </p>
                    <span className="text-[10px] text-slate-500 block">
                      {formData.asset_type} • {totalCapacity.toLocaleString()} kg payload
                    </span>
                  </div>
                </div>

                {/* Operational Status */}
                <div className="space-y-1 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-[9px] text-slate-400 uppercase font-bold block">Status</span>
                  <Badge className="text-[10px] px-2 py-0.5 font-bold bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200 border-none">
                    {formData.status}
                  </Badge>
                </div>

                {/* Trailer Details */}
                {hasTrailer && (
                  <div className="space-y-1 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                    <span className="text-[9px] text-slate-400 uppercase font-bold block">Attached Trailer</span>
                    <p className="text-[11px] font-mono font-bold text-purple-700 dark:text-purple-300 truncate">
                      {formData.trailer_number || 'Trailer Plate Pending'} ({trailerCap.toLocaleString()} kg)
                    </p>
                  </div>
                )}

                {/* Documents Summary */}
                <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 flex justify-between items-center text-[10px]">
                  <span className="text-slate-500 font-semibold">Attached Documents</span>
                  <Badge variant="secondary" className="text-[9px] font-bold px-1.5 py-0 h-4">
                    {files.length} {files.length === 1 ? 'File' : 'Files'}
                  </Badge>
                </div>
              </div>

              {/* Progress Bar */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1">
                <div className="flex justify-between text-[10px] font-semibold text-slate-500">
                  <span>Requirements</span>
                  <span>{filledCount} of {completionFields.length}</span>
                </div>
                <div className="w-full bg-slate-100 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden">
                  <div 
                    className="bg-brand h-full transition-all duration-300 rounded-full"
                    style={{ width: `${completionPct}%` }}
                  />
                </div>
              </div>

              <Button 
                size="sm" 
                onClick={handleSubmit} 
                disabled={updateMutation.isPending || !isFormValid}
                className="w-full h-8 text-xs bg-brand hover:bg-brand-hover text-white font-bold shadow-xs mt-1"
              >
                {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
              </Button>
            </Card>
          </div>

        </div>
      </div>

      <VehiclePreviewModal
        vehicle={previewVehicle}
        isOpen={!!previewVehicle}
        onClose={() => setPreviewVehicle(null)}
        onSelectDriver={(d) => setPreviewDriver(d)}
      />

      <DriverPreviewModal
        driver={previewDriver}
        isOpen={!!previewDriver}
        onClose={() => setPreviewDriver(null)}
        onSelectVehicle={(v) => setPreviewVehicle(v)}
      />
    </DashboardLayout>
  );
}
