"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Info,
  Plus,
  Printer,
  Trash2,
  XCircle,
} from "lucide-react";
import { RanoroLogo } from "@/components/brand/ranoro-logo";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useToast } from "@/hooks/use-toast";
import { BODYWORK_STAGES } from "@/lib/bodywork";
import { PROMO } from "@/lib/constants/business";
import {
  COLOR_GROUPS,
  CONTRAST_PAIRS,
  contrastRatio,
  tokenHex,
  type ColorToken,
  type ThemeScope,
} from "@/lib/design/tokens";
import { formatMXN } from "@/lib/money";
import { cn } from "@/lib/utils";

const tokenColor = (token: ColorToken) => `hsl(var(--${token}))`;

const BADGE_VARIANTS: ReadonlyArray<NonNullable<BadgeProps["variant"]>> = [
  "default",
  "secondary",
  "outline",
  "outline-solid",
  "destructive",
  "lightRed",
  "success",
  "lightGreen",
  "teal",
  "waiting",
  "blue",
  "purple",
  "lightPurple",
  "delivered",
  "black",
  "white",
  "lightGray",
];

const BUTTON_VARIANTS = ["default", "secondary", "outline", "outline-solid", "ghost", "link", "destructive"] as const;

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-4">
      <div>
        <h2 id={id} className="text-2xl font-bold tracking-tight">
          {title}
        </h2>
        {description && <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function Swatch({ token, uso }: { token: ColorToken; uso: string }) {
  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <div className="h-16 border-b" style={{ backgroundColor: tokenColor(token) }} />
      <div className="space-y-0.5 p-3">
        <p className="font-mono text-xs font-semibold">{token}</p>
        <p className="font-mono text-xs text-muted-foreground">{tokenHex("app", token)}</p>
        <p className="text-xs text-subtle-foreground">{uso}</p>
      </div>
    </div>
  );
}

function ContrastTable({ scope }: { scope: ThemeScope }) {
  const pairs = CONTRAST_PAIRS.filter((pair) => pair.scopes.includes(scope));
  return (
    <div className={cn("overflow-x-auto rounded-lg border", scope === "site" ? "theme-site" : "bg-card")}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Muestra</TableHead>
            <TableHead>Primer plano</TableHead>
            <TableHead>Fondo</TableHead>
            <TableHead className="text-right">Razón</TableHead>
            <TableHead className="text-right">Mínimo</TableHead>
            <TableHead>Resultado</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {pairs.map(({ fg, bg, min }) => {
            const ratio = contrastRatio(tokenHex(scope, fg), tokenHex(scope, bg));
            const pass = ratio >= min;
            const sample: CSSProperties = { color: tokenColor(fg), backgroundColor: tokenColor(bg) };
            return (
              <TableRow key={`${fg}-${bg}`}>
                <TableCell>
                  <span className="inline-flex h-8 min-w-24 items-center rounded-md border px-3 text-sm font-semibold" style={sample}>
                    {min === 3 ? "▬▬ ●" : "Texto Aa"}
                  </span>
                </TableCell>
                <TableCell className="font-mono text-xs">{fg}</TableCell>
                <TableCell className="font-mono text-xs">{bg}</TableCell>
                <TableCell className="text-right font-mono text-xs">{ratio.toFixed(2)}:1</TableCell>
                <TableCell className="text-right font-mono text-xs">{min}:1</TableCell>
                <TableCell>
                  <Badge variant={pass ? "success" : "lightRed"} className="gap-1">
                    {pass ? <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> : <XCircle className="h-3 w-3" aria-hidden="true" />}
                    {pass ? "Cumple AA" : "No cumple"}
                  </Badge>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function StagePattern() {
  const current = BODYWORK_STAGES.findIndex((stage) => stage.id === "paint");
  return (
    <ol aria-label="Etapas de ejemplo" className="grid grid-cols-5 gap-x-1 gap-y-3">
      {BODYWORK_STAGES.map((stage, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <li
            key={stage.id}
            aria-current={active ? "step" : undefined}
            className={cn(
              "border-t-[3px] pt-2.5 text-xs",
              done && "border-brand text-muted-foreground",
              active && "border-foreground font-bold text-foreground",
              !done && !active && "border-border text-subtle-foreground"
            )}
          >
            {stage.label}
          </li>
        );
      })}
    </ol>
  );
}

export function DesignSystemGuide() {
  const { toast } = useToast();
  const [motionKey, setMotionKey] = useState(0);
  const [progress, setProgress] = useState([57]);
  const [notes, setNotes] = useState("");
  const promoPrice = formatMXN(PROMO.pricePerPanelMXN);

  return (
    <TooltipProvider>
      <div className="mx-auto max-w-6xl space-y-14 pb-16">
        <header className="space-y-4">
          <p className="type-eyebrow">Sistema de diseño · Ranoro</p>
          <h1 className="type-display text-4xl md:text-5xl">Ranoro en Durango</h1>
          <p className="max-w-3xl text-muted-foreground">
            Tokens y componentes base de la app (clara neutra con rojo Ranoro) y del sitio público. Todo color sale de
            un token: la fuente es <code className="font-mono text-sm">src/app/globals.css</code> y la guía escrita está
            en <code className="font-mono text-sm">docs/design-system.md</code>.
          </p>
          <div className="flex flex-wrap items-end gap-8 rounded-lg border bg-card p-6">
            <div className="space-y-2">
              <p className="type-eyebrow">Emblema oficial (rojo)</p>
              <RanoroLogo className="h-9" />
            </div>
            <div className="space-y-2">
              <p className="type-eyebrow">Versión monocromática (impresión B/N)</p>
              <RanoroLogo tone="black" className="h-9" />
            </div>
          </div>
        </header>

        <Section
          id="color"
          title="Color"
          description="Valores de la app. Superficies neutras limpias (gris claro y blanco), texto grafito y rojo Ranoro para marca y acciones principales."
        >
          {COLOR_GROUPS.map((group) => (
            <div key={group.titulo} className="space-y-2">
              <h3 className="type-eyebrow">{group.titulo}</h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {group.tokens.map((info) => (
                  <Swatch key={info.token} token={info.token} uso={info.uso} />
                ))}
              </div>
            </div>
          ))}
        </Section>

        <Section
          id="rojo"
          title="Reglas del rojo"
          description="El rojo Ranoro identifica la marca y las acciones principales; errores y borrados usan un carmesí oscuro propio."
        >
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Rojo Ranoro (primary y brand)</CardTitle>
                <CardDescription>Identidad y acción principal.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                  <li>Emblema Ranoro®, botones principales, barra de la sección activa, etapas completadas y avance.</li>
                  <li>
                    La palabra <span className="font-semibold text-brand-text">promo</span>.
                  </li>
                  <li>No se usa para errores ni eliminaciones destructivas.</li>
                </ul>
                <StagePattern />
                <Progress value={progress[0]} aria-label="Avance de la fecha compromiso" className="[&>div]:bg-brand" />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Error y borrar (destructive)</CardTitle>
                <CardDescription>Siempre con ícono, texto explícito y confirmación.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <Alert variant="destructive">
                  <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                  <AlertTitle>No se pudo guardar la orden</AlertTitle>
                  <AlertDescription>Revisa la conexión e inténtalo otra vez.</AlertDescription>
                </Alert>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="destructive">
                      <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                      Eliminar pieza
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>¿Eliminar la pieza de la orden?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Se quitará de la cotización. Esta acción de ejemplo no guarda nada.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancelar</AlertDialogCancel>
                      <AlertDialogAction className={buttonVariants({ variant: "destructive" })}>
                        <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                        Sí, eliminar
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </CardContent>
            </Card>
          </div>
        </Section>

        <Section id="contraste" title="Contraste AA" description="Medido con la fórmula WCAG 2.x sobre los valores de los tokens. Texto ≥ 4.5:1; bordes de campos, foco y marcas ≥ 3:1.">
          <Tabs defaultValue="app">
            <TabsList>
              <TabsTrigger value="app">App (clara)</TabsTrigger>
              <TabsTrigger value="site">Sitio (oscuro)</TabsTrigger>
            </TabsList>
            <TabsContent value="app">
              <ContrastTable scope="app" />
            </TabsContent>
            <TabsContent value="site">
              <ContrastTable scope="site" />
            </TabsContent>
          </Tabs>
        </Section>

        <Section id="tipografia" title="Tipografía" description="Archivo, una sola familia con eje de ancho: ancha en títulos y cifras de la app, condensada en el sitio.">
          <Card>
            <CardContent className="space-y-5 pt-6">
              <div>
                <p className="type-eyebrow">type-display · título de pantalla</p>
                <p className="type-display text-3xl md:text-4xl">Orden RNR de ejemplo</p>
              </div>
              <div>
                <p className="type-eyebrow">text-2xl font-bold · sección</p>
                <p className="text-2xl font-bold tracking-tight">Piezas y tratamientos</p>
              </div>
              <div>
                <p className="type-eyebrow">CardTitle · tarjeta</p>
                <p className="text-xl font-bold leading-tight tracking-tight">Puerta delantera izquierda</p>
              </div>
              <div>
                <p className="type-eyebrow">text-sm · cuerpo</p>
                <p className="text-sm">Texto principal de la interfaz, 14 px.</p>
                <p className="text-sm text-muted-foreground">Texto secundario para descripciones.</p>
                <p className="text-xs text-subtle-foreground">Texto tenue para notas y migas.</p>
              </div>
              <div className="flex flex-wrap items-end gap-8">
                <div>
                  <p className="type-eyebrow">type-figure · cifra</p>
                  <p className="type-figure text-2xl">{promoPrice}</p>
                </div>
                <div>
                  <p className="type-eyebrow">type-eyebrow · etiqueta</p>
                  <p className="type-eyebrow">Fecha compromiso</p>
                </div>
                <div>
                  <p className="type-eyebrow">brand-text · promo</p>
                  <p className="text-sm text-muted-foreground">
                    Enderezado y pintura · <span className="text-brand-text">promo</span>
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </Section>

        <Section id="forma" title="Espacio, radios y sombras" description="Escala de 4 px de Tailwind. Controles de 40 px (h-control) y 44 px en táctil (h-touch).">
          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle>Espacio</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {[1, 2, 3, 4, 6, 8, 12].map((step) => (
                  <div key={step} className="flex items-center gap-3 text-xs text-muted-foreground">
                    <span className="w-8 font-mono">{step * 4}px</span>
                    <span className="h-3 bg-foreground/70" style={{ width: `calc(var(--spacing) * ${step})` }} />
                  </div>
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Radios</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-3 text-xs text-muted-foreground">
                {[
                  ["rounded-sm", "rounded-sm"],
                  ["rounded-md · control", "rounded-md"],
                  ["rounded-lg · tarjeta", "rounded-lg"],
                  ["rounded-full · chip", "rounded-full"],
                ].map(([label, cls]) => (
                  <div key={cls} className="space-y-1">
                    <div className={cn("h-12 border-2 border-foreground/70 bg-muted", cls)} />
                    <p>{label}</p>
                  </div>
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Sombras</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-4 text-xs text-muted-foreground">
                {["shadow-xs", "shadow-sm", "shadow-md", "shadow-lg", "shadow-xl", "shadow-2xl"].map((cls) => (
                  <div key={cls} className={cn("rounded-md bg-card p-3", cls)}>
                    {cls}
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </Section>

        <Section
          id="movimiento"
          title="Movimiento"
          description="Rápido y sobrio: 120 ms al salir, 180 ms al entrar, 280 ms para paneles. Con «reducir movimiento» del sistema, todo se vuelve instantáneo."
        >
          <div className="flex flex-wrap items-center gap-6 rounded-lg border bg-card p-6">
            <Button variant="outline" onClick={() => setMotionKey((key) => key + 1)}>
              Repetir entrada
            </Button>
            <div key={motionKey} className="animate-in fade-in-0 zoom-in-95 slide-in-from-bottom-2 rounded-md border bg-muted px-4 py-3 text-sm">
              animate-in · fade-in-0 · zoom-in-95
            </div>
            <div className="w-56 space-y-2">
              <Label htmlFor="guia-avance">Avance de ejemplo</Label>
              <Slider id="guia-avance" value={progress} onValueChange={setProgress} max={100} step={1} />
            </div>
          </div>
        </Section>

        <Section id="componentes" title="Componentes" description="shadcn/ui sobre los tokens. El botón principal usa rojo Ranoro; borrado y error usan carmesí oscuro con ícono y confirmación.">
          <Card>
            <CardHeader>
              <CardTitle>Botones</CardTitle>
              <CardDescription>Variantes y tamaños.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-3">
                {BUTTON_VARIANTS.map((variant) => (
                  <Button key={variant} variant={variant}>
                    {variant === "destructive" && <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />}
                    {variant}
                  </Button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Button size="sm">Pequeño</Button>
                <Button>Normal</Button>
                <Button size="lg">Táctil 44 px</Button>
                <Button size="icon" variant="outline" aria-label="Imprimir">
                  <Printer className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button disabled>Deshabilitado</Button>
                <Button variant="outline">
                  <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
                  Agregar pieza
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Insignias</CardTitle>
              <CardDescription>Las variantes heredadas ya salen de tokens de estado.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {BADGE_VARIANTS.map((variant) => (
                <Badge key={variant} variant={variant}>
                  {variant}
                </Badge>
              ))}
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <Alert>
              <Info className="h-4 w-4" aria-hidden="true" />
              <AlertTitle>Aviso neutro</AlertTitle>
              <AlertDescription>Información general sin estado.</AlertDescription>
            </Alert>
            <Alert variant="info">
              <Info className="h-4 w-4" aria-hidden="true" />
              <AlertTitle>En proceso</AlertTitle>
              <AlertDescription>La orden está en la etapa de pintura.</AlertDescription>
            </Alert>
            <Alert variant="success">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <AlertTitle>Pago registrado</AlertTitle>
              <AlertDescription>El cobro quedó guardado.</AlertDescription>
            </Alert>
            <Alert variant="warning">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              <AlertTitle>Fecha compromiso cerca</AlertTitle>
              <AlertDescription>Faltan dos días hábiles.</AlertDescription>
            </Alert>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Formularios</CardTitle>
              <CardDescription>Bordes de campo con 3:1 sobre el fondo.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-5 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="guia-nombre">Nombre</Label>
                <Input id="guia-nombre" placeholder="Nombre del cliente" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="guia-error">Con error</Label>
                <Input id="guia-error" defaultValue="sin @" error="Escribe un correo válido." />
              </div>
              <div className="space-y-2">
                <Label htmlFor="guia-pieza">Pieza</Label>
                <Select defaultValue="puerta">
                  <SelectTrigger id="guia-pieza">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="puerta">Puerta</SelectItem>
                    <SelectItem value="cofre">Cofre</SelectItem>
                    <SelectItem value="defensa">Defensa</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="guia-notas">Notas</Label>
                <Textarea
                  id="guia-notas"
                  placeholder="Detalles del daño"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                />
              </div>
              <div className="flex items-center gap-2">
                <Checkbox id="guia-check" defaultChecked />
                <Label htmlFor="guia-check">Incluye pintura</Label>
              </div>
              <div className="flex items-center gap-2">
                <Switch id="guia-switch" defaultChecked />
                <Label htmlFor="guia-switch">Avisar al cliente</Label>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Tabla</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Pieza</TableHead>
                    <TableHead>Tratamiento</TableHead>
                    <TableHead>Estado</TableHead>
                    <TableHead className="text-right">Importe</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow>
                    <TableCell className="font-medium">Puerta delantera izquierda</TableCell>
                    <TableCell>Enderezado y pintura</TableCell>
                    <TableCell>
                      <Badge variant="blue">En pintura</Badge>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{promoPrice}</TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="font-medium">Defensa trasera</TableCell>
                    <TableCell>Pintura</TableCell>
                    <TableCell>
                      <Badge variant="success">Terminada</Badge>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{promoPrice}</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Capas</CardTitle>
              <CardDescription>Diálogo, panel lateral, menú, globo y avisos.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-3">
              <Dialog>
                <DialogTrigger asChild>
                  <Button variant="outline">Diálogo</Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Avanzar a pulido</DialogTitle>
                    <DialogDescription>Ejemplo de diálogo; no cambia ninguna orden.</DialogDescription>
                  </DialogHeader>
                  <DialogFooter>
                    <Button>Entendido</Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
              <Sheet>
                <SheetTrigger asChild>
                  <Button variant="outline">Panel lateral</Button>
                </SheetTrigger>
                <SheetContent>
                  <SheetHeader>
                    <SheetTitle>Panel lateral</SheetTitle>
                    <SheetDescription>Superficie clara con sombra; sin fondos oscuros.</SheetDescription>
                  </SheetHeader>
                </SheetContent>
              </Sheet>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline">
                    Menú
                    <ChevronDown className="ml-2 h-4 w-4" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuLabel>Orden</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem>Imprimir hoja</DropdownMenuItem>
                  <DropdownMenuItem>Compartir enlace</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline">Popover</Button>
                </PopoverTrigger>
                <PopoverContent className="w-64 p-4 text-sm">Contenido flotante sobre tarjeta.</PopoverContent>
              </Popover>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="outline">Globo</Button>
                </TooltipTrigger>
                <TooltipContent>Texto de ayuda breve</TooltipContent>
              </Tooltip>
              <Separator orientation="vertical" className="h-10" />
              <Button variant="secondary" onClick={() => toast({ title: "Aviso", description: "Mensaje informativo de ejemplo." })}>
                Aviso
              </Button>
              <Button
                variant="secondary"
                onClick={() => toast({ title: "Guardado", description: "Ejemplo de éxito.", variant: "success" })}
              >
                Aviso de éxito
              </Button>
              <Button
                variant="secondary"
                onClick={() => toast({ title: "No se pudo guardar", description: "Ejemplo de error.", variant: "destructive" })}
              >
                Aviso de error
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Carga</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <Skeleton className="h-5 w-1/3" />
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-24 w-full" />
            </CardContent>
          </Card>
        </Section>

        <Section
          id="sitio"
          title="Ámbito del sitio"
          description="La clase theme-site cambia los mismos tokens a la paleta oscura de bandas editoriales del sitio público, que se alterna con secciones claras (.theme-app)."
        >
          <div className="theme-site space-y-6 rounded-2xl p-8">
            <RanoroLogo className="h-9" />
            <p className="type-eyebrow">Taller de enderezado y pintura</p>
            <p className="type-display text-5xl md:text-6xl">Enderezado y pintura</p>
            <p className="max-w-xl text-muted-foreground">
              Texto secundario sobre grafito. Precio por pieza: <span className="type-figure text-foreground">{promoPrice}</span>,{" "}
              <span className="text-brand-text">IVA incluido</span>.
            </p>
            <div className="flex flex-wrap gap-3">
              <Button size="lg">Botón principal del sitio</Button>
              <Button size="lg" variant="outline">
                Secundario
              </Button>
            </div>
          </div>
        </Section>
      </div>
    </TooltipProvider>
  );
}
