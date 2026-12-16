// src/app/(app)/vehiculos/components/vehicle-form.tsx
"use client";

import { useEffect, useState, useMemo } from "react";
import { useFormContext } from "react-hook-form";
import {
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
  FormDescription,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { capitalizeWords } from "@/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { vehicleService } from "@/lib/services";
import { normalizePlate } from "@/lib/vehicles/plate";
import { listMakeNames, listModelNames, type CatalogMake } from "@/lib/vehicles/catalog";
import type { VehicleFormValues } from "@/schemas/vehicle-form-schema";

// Un vehículo viejo puede traer una marca o un modelo que ya no está en el catálogo (o con otras mayúsculas): se
// agrega a las opciones para que el Select lo muestre y editar el vehículo no lo borre.
const withCurrent = (options: string[], current: string | undefined) =>
  current && !options.includes(current) ? [current, ...options] : options;

export function VehicleForm() {
  const [catalog, setCatalog] = useState<CatalogMake[]>([]);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(true);
  const [catalogFailed, setCatalogFailed] = useState(false);

  const { control, watch, setValue } = useFormContext<VehicleFormValues>();

  const watchedMake = watch("make");
  const watchedModel = watch("model");

  useEffect(() => {
    let cancelled = false;
    vehicleService
      .getVehicleCatalogCached()
      .then((data) => {
        if (!cancelled) setCatalog(data);
      })
      .catch((error) => {
        console.error("Error loading vehicle catalog:", error);
        if (!cancelled) setCatalogFailed(true);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingCatalog(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const makes = useMemo(() => withCurrent(listMakeNames(catalog), watchedMake), [catalog, watchedMake]);

  const models = useMemo(() => {
    if (!watchedMake) return [];
    const selected = catalog.find((entry) => entry.make === watchedMake);
    return withCurrent(listModelNames(selected?.models), watchedModel);
  }, [watchedMake, watchedModel, catalog]);

  const allYears = useMemo(() => {
    const currentYear = new Date().getFullYear();
    return Array.from({ length: 50 }, (_, i) => currentYear + 1 - i);
  }, []);

  return (
    <div className="space-y-6">
        <Card>
          <CardHeader className="pb-4">
            <CardTitle className="text-lg">Detalles del Vehículo</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <FormField control={control} name="licensePlate" render={({ field }) => (
                <FormItem>
                  <FormLabel>Placa</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="Ej: ABC123A"
                      autoComplete="off"
                      {...field}
                      value={field.value ?? ''}
                      onChange={e => field.onChange(normalizePlate(e.target.value))}
                      containerClassName="bg-card"
                    />
                  </FormControl>
                  <FormDescription>Sin guiones ni espacios.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}/>

              <FormField control={control} name="make" render={({ field }) => (
                <FormItem>
                  <FormLabel>Marca</FormLabel>
                  <Select
                    onValueChange={(value) => {
                      field.onChange(value);
                      setValue("model", "");
                    }}
                    value={field.value ?? ''}
                    disabled={isLoadingCatalog}
                  >
                    <FormControl>
                      <SelectTrigger className="bg-card">
                        <SelectValue placeholder={isLoadingCatalog ? "Cargando..." : "Seleccione..."} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {makes.map(make => <SelectItem key={`make-${make}`} value={make}>{make}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  {catalogFailed && (
                    <FormDescription>No se pudo cargar el catálogo de marcas. Cierra y vuelve a abrir.</FormDescription>
                  )}
                  <FormMessage />
                </FormItem>
              )}/>

              <FormField control={control} name="model" render={({ field }) => (
                <FormItem>
                  <FormLabel>Modelo</FormLabel>
                  <Select
                    onValueChange={(value) => {
                      field.onChange(value);
                    }}
                    value={field.value ?? ''}
                    disabled={!watchedMake}
                  >
                    <FormControl>
                      <SelectTrigger className="bg-card">
                        <SelectValue placeholder="Seleccione..." />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {models.map(model => <SelectItem key={`model-${model}`} value={model}>{model}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}/>

              <FormField control={control} name="year" render={({ field }) => (
                <FormItem>
                  <FormLabel>Año</FormLabel>
                  <Select
                    onValueChange={(val) => {
                      const num = Number(val);
                      field.onChange(isNaN(num) ? undefined : num);
                    }}
                    value={field.value ? String(field.value) : ''}
                  >
                    <FormControl>
                      <SelectTrigger className="bg-card">
                        <SelectValue placeholder="Seleccione..." />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {allYears.map(year => <SelectItem key={`year-${year}`} value={String(year)}>{year}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}/>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <FormField control={control} name="color" render={({ field }) => ( <FormItem><FormLabel>Color (Opcional)</FormLabel><FormControl><Input placeholder="Ej: Blanco" {...field} value={field.value ?? ''} onChange={e => field.onChange(capitalizeWords(e.target.value))} containerClassName="bg-card" /></FormControl><FormMessage /></FormItem> )}/>

              <FormField control={control} name="engine" render={({ field }) => (
                <FormItem>
                  <FormLabel>Tipo de Motor (Opcional)</FormLabel>
                  <FormControl>
                     <Input placeholder="Ej: 2.0L 4 Cilindros" {...field} value={field.value ?? ''} containerClassName="bg-card" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}/>

              <FormField control={control} name="vin" render={({ field }) => ( <FormItem><FormLabel>Serie (VIN)</FormLabel><FormControl><Input placeholder="Número de Serie" {...field} value={field.value ?? ''} onChange={e => field.onChange(e.target.value.toUpperCase())} containerClassName="bg-card" /></FormControl><FormMessage /></FormItem> )}/>
              <FormField control={control} name="engineSerialNumber" render={({ field }) => ( <FormItem><FormLabel>Número de Motor</FormLabel><FormControl><Input placeholder="Serie del Motor" {...field} value={field.value ?? ''} onChange={e => field.onChange(e.target.value.toUpperCase())} containerClassName="bg-card" /></FormControl><FormMessage /></FormItem> )}/>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-4">
            <CardTitle className="text-lg">Datos del Propietario</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField
              control={control}
              name="ownerName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nombre del Propietario</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="Ej: Juan Pérez"
                      {...field}
                      value={field.value ?? ''}
                      onChange={(e) => field.onChange(capitalizeWords(e.target.value))}
                      containerClassName="bg-card"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField control={control} name="ownerPhone" render={({ field }) => ( <FormItem><FormLabel>Teléfono (Opcional)</FormLabel><FormControl><Input type="tel" inputMode="tel" placeholder="Ej: 618 123 4567" {...field} value={field.value ?? ''} containerClassName="bg-card" /></FormControl><FormMessage /></FormItem> )}/>
          </CardContent>
        </Card>
    </div>
  );
}
