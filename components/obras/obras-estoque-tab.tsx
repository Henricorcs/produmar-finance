"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  BarChart3,
  CalendarDays,
  ChevronRight,
  HardHat,
  MapPin,
  MapPinned,
  Plus,
  Receipt,
  Search,
  Users,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn, formatBRL } from "@/lib/utils";
import { ObrasRelatorioMensal } from "./obras-relatorio-mensal";
import { num } from "@/components/almoxarifado/supply-shared";
import { SupplyObraDialog } from "./estoque-obra-dialog";
import { SupplyObraCard, SupplyObraDetailDialog } from "./estoque-obra-detail-dialog";
import { SupplyObraSectorsDialog } from "./estoque-obra-sectors-dialog";
import { LocaisDialog } from "./locais-dialog";
import { DespesaDialog } from "./despesa-dialog";
import { CorrigirMaterialDialog, MaterialObraDialog } from "./material-obra-dialog";
import { DiariasSemObraDialog } from "./diarias-sem-obra-dialog";
import { EmptyState } from "./obra-shared";
import type {
  Diarista,
  DiaristaDia,
  SupplyCategory,
  SupplyFenceRunView,
  SupplyItemWithStock,
  SupplyLocal,
  SupplyObraDespesa,
  SupplyObraExtrato,
  SupplyObraSector,
  SupplyObraServicoView,
  SupplyObraUsage,
} from "@/lib/types";

interface Props {
  obras: SupplyObraUsage[];
  /** Setores de todas as obras — cada diálogo filtra os da obra que abriu. */
  sectors: SupplyObraSector[];
  /** Locais onde as obras acontecem — Fazenda 01, Sítio... (migration 066). */
  locais?: SupplyLocal[];
  /** Metros de cerca — o detalhe da obra mostra o resumo por setor. */
  fenceRuns: SupplyFenceRunView[];
  /** Serviços por empreita / por metro lançados nos setores (migration 069). */
  servicos?: SupplyObraServicoView[];
  /** Cadastro de Colaboradores — quem pode receber pelo serviço. */
  colaboradores?: Diarista[];
  /** O estoque com saldo — é dele que sai o material lançado na obra. */
  supplyItems?: SupplyItemWithStock[];
  /** Categorias do Estoque — só para cadastrar o material que faltava. */
  supplyCategories?: SupplyCategory[];
  /** Diárias lançadas sem obra — sobraram de antes de a obra virar regra. */
  diasSemObra?: DiaristaDia[];
}

/** A chave de agrupamento das obras sem local — vale como um grupo à parte. */
const SEM_LOCAL = "sem-local";

/** Um setor com as obras dele e a conta somada. */
interface Setor {
  id: string;
  nome: string;
  obras: SupplyObraUsage[];
  total: number;
  material: number;
  maoDeObra: number;
  despesas: number;
}

/** De onde vem o custo de um conjunto de obras. */
function somar(lista: SupplyObraUsage[]) {
  let material = 0;
  let maoDeObra = 0;
  let despesas = 0;
  let maquinas = 0;
  for (const o of lista) {
    material += num(o.total_value);
    // diária e serviço são as duas formas de pagar gente: no número do topo
    // eles andam juntos, e o detalhe da obra é que separa um do outro
    maoDeObra += num(o.labor_value) + num(o.service_value);
    despesas += num(o.expense_value);
    // a máquina pesada da diária (132) entra junto da despesa no topo; o
    // detalhe da obra é que mostra ela separada
    maquinas += num(o.machine_value);
  }
  despesas += maquinas;
  return { material, maoDeObra, despesas, maquinas, total: material + maoDeObra + despesas };
}

/** As obras separadas por setor: maior gasto primeiro, "Sem setor" por último. */
function agrupar(lista: SupplyObraUsage[]): Setor[] {
  const map = new Map<string, { id: string; nome: string; obras: SupplyObraUsage[] }>();
  for (const o of lista) {
    const key = o.local_id ?? SEM_LOCAL;
    const g = map.get(key) ?? { id: key, nome: o.local_name ?? "Sem setor", obras: [] };
    g.obras.push(o);
    map.set(key, g);
  }
  return Array.from(map.values())
    .map((g) => {
      const s = somar(g.obras);
      return { ...g, total: s.total, material: s.material, maoDeObra: s.maoDeObra, despesas: s.despesas };
    })
    .sort((a, b) => {
      if (a.id === SEM_LOCAL) return 1;
      if (b.id === SEM_LOCAL) return -1;
      return b.total - a.total;
    });
}

/**
 * O cartão do setor na primeira tela: nome, quantas obras, quanto já custou e
 * uma barrinha mostrando o peso do material, da mão de obra e das despesas.
 */
function SetorCard({ setor, onOpen }: { setor: Setor; onOpen: () => void }) {
  const semSetor = setor.id === SEM_LOCAL;
  const t = setor.total || 1;
  const partes = [
    { v: setor.material, cor: "bg-orange-400", nome: "Material" },
    { v: setor.maoDeObra, cor: "bg-emerald-500", nome: "Mão de obra" },
    { v: setor.despesas, cor: "bg-violet-500", nome: "Despesas" },
  ];
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "w-full rounded-2xl border bg-white p-4 text-left transition-colors active:scale-[0.99] hover:border-produmar-200 dark:bg-slate-900 dark:hover:border-produmar-800",
        semSetor
          ? "border-dashed border-amber-300 dark:border-amber-800"
          : "border-slate-200 dark:border-slate-700"
      )}
    >
      <div className="flex items-center gap-3">
        <span
          className={cn(
            "w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0",
            semSetor
              ? "bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400"
              : "bg-sky-50 text-sky-600 dark:bg-sky-900/30 dark:text-sky-400"
          )}
        >
          <MapPinned className="w-5 h-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-base font-semibold text-slate-800 dark:text-slate-100 truncate">
            {setor.nome}
          </p>
          <p className="text-xs text-slate-400">
            {setor.obras.length === 1 ? "1 obra" : `${setor.obras.length} obras`}
          </p>
        </div>
        <div className="text-right flex-shrink-0">
          <p className="text-base font-bold text-slate-800 dark:text-slate-100 tabular-nums">
            {formatBRL(setor.total)}
          </p>
          <p className="text-[10px] text-slate-400 uppercase tracking-wide">gasto</p>
        </div>
        <ChevronRight className="w-4 h-4 text-slate-300 dark:text-slate-600 flex-shrink-0" />
      </div>
      {setor.total > 0 && (
        <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          {partes.map((p) =>
            p.v > 0 ? (
              <span
                key={p.nome}
                title={`${p.nome}: ${formatBRL(p.v)}`}
                className={p.cor}
                style={{ width: `${(p.v / t) * 100}%` }}
              />
            ) : null
          )}
        </div>
      )}
    </button>
  );
}

/**
 * A lista de OBRAS (tabela supply_obras) — o coração do módulo.
 *
 * A obra é o serviço; o LOCAL é onde ele acontece (Fazenda 01, Sítio) e o SETOR
 * é o pedaço dentro dela (entrada, curral). Por isso a lista vem agrupada por
 * local: é assim que se enxerga quanto uma fazenda inteira já custou.
 *
 * O custo mostrado tem quatro origens: o material que saiu do Estoque, as
 * diárias lançadas na obra, a despesa avulsa comprada direto para ela e o
 * serviço combinado com o profissional no setor (empreita ou metro).
 */
export function ObrasEstoqueTab({
  obras,
  sectors,
  locais = [],
  fenceRuns,
  servicos = [],
  colaboradores = [],
  supplyItems = [],
  supplyCategories = [],
  diasSemObra = [],
}: Props) {
  const [obraDialogOpen, setObraDialogOpen] = useState(false);
  const [editObra, setEditObra] = useState<SupplyObraUsage | null>(null);
  const [detailObraId, setDetailObraId] = useState<string | null>(null);
  /** Cadastro dos setores da obra (o "Setor aplicado" do técnico). */
  const [sectorsOpen, setSectorsOpen] = useState(false);
  const [sectorsObraId, setSectorsObraId] = useState<string | null>(null);
  /** Cadastro dos locais — a lista de fazendas/sítios. */
  const [locaisOpen, setLocaisOpen] = useState(false);
  /**
   * Despesa avulsa da obra. Mora aqui, e não dentro do detalhe, porque dois
   * diálogos abertos ao mesmo tempo se atropelam: o detalhe fecha, a despesa
   * abre, e ao sair o detalhe volta — já com o extrato recarregado.
   */
  const [despesaOpen, setDespesaOpen] = useState(false);
  const [despesaObra, setDespesaObra] = useState<SupplyObraUsage | null>(null);
  const [editDespesa, setEditDespesa] = useState<SupplyObraDespesa | null>(null);
  /** Material usado na obra — mesmo vaivém da despesa: sai do detalhe e volta. */
  const [materialOpen, setMaterialOpen] = useState(false);
  const [materialObra, setMaterialObra] = useState<SupplyObraUsage | null>(null);
  /** A baixa que já existe e está sendo corrigida — null lança uma nova. */
  const [materialLinha, setMaterialLinha] = useState<SupplyObraExtrato | null>(null);
  /** Pôr na obra as diárias que ficaram soltas (a obra é obrigatória só agora). */
  const [soltasOpen, setSoltasOpen] = useState(false);
  const [soltasObraId, setSoltasObraId] = useState<string | null>(null);

  const [visao, setVisao] = useState<"lista" | "relatorio">("lista");
  const [search, setSearch] = useState("");
  /**
   * O setor aberto — "" = a tela dos setores. A tela de Obras agora tem dois
   * passos: primeiro um cartão por setor (Fazenda 01, Fazenda 02...), e só ao
   * tocar num deles aparecem as obras dele. Antes vinham as 29 obras de uma
   * vez, uma embaixo da outra, e a tela ficava poluída.
   */
  const [localFiltro, setLocalFiltroState] = useState("");

  // O setor aberto fica no endereço (?setor=): recarregar a página ou voltar
  // de outra tela devolve a pessoa para dentro do mesmo setor.
  useEffect(() => {
    try {
      const s = new URL(window.location.href).searchParams.get("setor");
      if (s) setLocalFiltroState(s);
    } catch {}
  }, []);

  const setLocalFiltro = useCallback((id: string) => {
    setLocalFiltroState(id);
    try {
      const url = new URL(window.location.href);
      if (id) url.searchParams.set("setor", id);
      else url.searchParams.delete("setor");
      window.history.replaceState(window.history.state, "", url.toString());
    } catch {}
    window.scrollTo({ top: 0 });
  }, []);

  // o diálogo deriva do id para refletir os dados recarregados do servidor
  const detailObra = useMemo(
    () => (detailObraId ? obras.find((o) => o.id === detailObraId) ?? null : null),
    [detailObraId, obras]
  );

  /** As obras do setor aberto — ou todas, na tela dos setores. */
  const obrasDoSetor = useMemo(
    () => (localFiltro ? obras.filter((o) => (o.local_id ?? SEM_LOCAL) === localFiltro) : obras),
    [obras, localFiltro]
  );

  // Os números do topo acompanham: dentro da Fazenda 01, são os da Fazenda 01
  const totais = useMemo(() => somar(obrasDoSetor), [obrasDoSetor]);

  const filtradas = useMemo(() => {
    const q = search.trim().toUpperCase();
    return obrasDoSetor.filter((o) => {
      if (!q) return true;
      return (
        o.name.includes(q) ||
        (o.client ?? "").includes(q) ||
        (o.local_name ?? "").toUpperCase().includes(q)
      );
    });
  }, [obrasDoSetor, search]);

  /**
   * As obras agrupadas por local, com o total de cada um. É o retrato que o
   * dono pede: "quanto já gastei na Fazenda 01, somando tudo que tem lá".
   */
  const grupos = useMemo(() => agrupar(filtradas), [filtradas]);
  /** Os cartões da tela dos setores: sempre todos, sem a busca. */
  const setores = useMemo(() => agrupar(obras), [obras]);

  /** O setor aberto (some se o setor do endereço não existe mais). */
  const setorAberto = localFiltro ? setores.find((g) => g.id === localFiltro) ?? null : null;
  const emBusca = search.trim() !== "";

  /** A lista de obras (o que já existia) ou o relatório de gastos mês a mês. */
  const seletorVisao =
    obras.length > 0 ? (
      <div className="grid grid-cols-2 gap-2">
        {(
          [
            ["lista", "Obras", HardHat],
            ["relatorio", "Gastos por mês", BarChart3],
          ] as const
        ).map(([v, label, Icone]) => (
          <button
            key={v}
            type="button"
            onClick={() => setVisao(v)}
            className={cn(
              "h-10 rounded-xl border text-sm font-medium flex items-center justify-center gap-1.5 transition-colors",
              visao === v
                ? "bg-produmar-600 border-produmar-600 text-white"
                : "bg-white border-slate-200 text-slate-600 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-300"
            )}
          >
            <Icone className="w-4 h-4" />
            {label}
          </button>
        ))}
      </div>
    ) : null;

  function openSectors(obraId: string | null) {
    setSectorsObraId(obraId);
    setSectorsOpen(true);
  }

  function openNew() {
    setEditObra(null);
    setObraDialogOpen(true);
  }

  /** Sai do detalhe e abre a despesa — `null` lança uma nova. */
  function abrirDespesa(obra: SupplyObraUsage, despesa: SupplyObraDespesa | null) {
    setDetailObraId(null);
    setDespesaObra(obra);
    setEditDespesa(despesa);
    setDespesaOpen(true);
  }

  /** Fechou a despesa (salvou ou desistiu): volta para o detalhe de onde veio. */
  function fecharDespesa() {
    setDespesaOpen(false);
    if (despesaObra) setDetailObraId(despesaObra.id);
  }

  /**
   * Sai do detalhe e abre o material desta obra: `null` lança uma baixa nova,
   * uma linha do extrato abre a correção daquela baixa.
   */
  function abrirMaterial(obra: SupplyObraUsage, linha: SupplyObraExtrato | null) {
    setDetailObraId(null);
    setMaterialObra(obra);
    setMaterialLinha(linha);
    setMaterialOpen(true);
  }

  /** Fechou o material (lançou ou desistiu): volta para o detalhe da obra. */
  function fecharMaterial() {
    setMaterialOpen(false);
    if (materialObra) setDetailObraId(materialObra.id);
  }

  /**
   * Abre as diárias soltas. Vindo de uma obra, ela já entra escolhida; vindo do
   * atalho do topo, o chefe escolhe qual recebe.
   */
  function abrirSoltas(obra: SupplyObraUsage | null) {
    if (obra) setDetailObraId(null);
    setSoltasObraId(obra?.id ?? null);
    setSoltasOpen(true);
  }

  /** Fechou: volta para o detalhe, se foi de lá que veio. */
  function fecharSoltas() {
    setSoltasOpen(false);
    if (soltasObraId) setDetailObraId(soltasObraId);
  }

  if (visao === "relatorio" && obras.length > 0) {
    return (
      <div className="space-y-4">
        {seletorVisao}
        <ObrasRelatorioMensal obras={obras} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {seletorVisao}

      {/* Ações */}
      <div className="flex items-center justify-end gap-2 flex-wrap">
        <Button variant="outline" size="sm" onClick={() => setLocaisOpen(true)}>
          <MapPinned className="w-3.5 h-3.5" />
          Setores
          {locais.length > 0 && (
            <span className="opacity-60 tabular-nums">{locais.length}</span>
          )}
        </Button>
        {obras.length > 0 && (
          <Button variant="outline" size="sm" onClick={() => openSectors(null)}>
            <MapPin className="w-3.5 h-3.5" />
            Setores e serviços
            {sectors.length > 0 && (
              <span className="opacity-60 tabular-nums">{sectors.length}</span>
            )}
          </Button>
        )}
        {/* Sobrou diária de antes de a obra virar obrigatória: enquanto houver,
            o atalho fica à vista — some sozinho quando tudo estiver na sua obra */}
        {diasSemObra.length > 0 && obras.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => abrirSoltas(null)}
            className="border-amber-300 text-amber-700 dark:border-amber-800 dark:text-amber-400"
          >
            <CalendarDays className="w-3.5 h-3.5" />
            Diárias sem obra
            <span className="opacity-60 tabular-nums">{diasSemObra.length}</span>
          </Button>
        )}
        <Button size="sm" onClick={openNew}>
          <Plus className="w-3.5 h-3.5" />
          Nova obra
        </Button>
      </div>

      {obras.length === 0 ? (
        <EmptyState
          icon={HardHat}
          text="Nenhuma obra cadastrada ainda."
          hint="Cadastre as obras para saber quanto cada uma custou — material e diárias."
          action={
            <Button size="sm" onClick={openNew}>
              <Plus className="w-4 h-4" /> Nova obra
            </Button>
          }
        />
      ) : (
        <>
          {/* Dentro de um setor: o caminho de volta e o nome dele em cima */}
          {setorAberto && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setLocalFiltro("");
                }}
                className="flex items-center gap-1.5 h-11 pl-2 pr-3 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-produmar-700 active:scale-[0.97] dark:border-slate-700 dark:bg-slate-900 dark:text-produmar-400 flex-shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                Setores
              </button>
              <div className="min-w-0 flex-1">
                <p className="text-base font-semibold text-slate-800 dark:text-slate-100 truncate flex items-center gap-1.5">
                  <MapPinned className="w-4 h-4 text-sky-500 flex-shrink-0" />
                  {setorAberto.nome}
                </p>
                <p className="text-[11px] text-slate-400">
                  {setorAberto.obras.length === 1 ? "1 obra" : `${setorAberto.obras.length} obras`}
                </p>
              </div>
            </div>
          )}

          {/* Quanto tudo já custou, e de onde vem o custo — do setor aberto,
              ou de todos na tela dos setores */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <Kpi
              icon={Wallet}
              label="Gasto total"
              value={formatBRL(totais.total)}
              tone="produmar"
            />
            <Kpi
              icon={HardHat}
              label="Material"
              value={formatBRL(totais.material)}
              tone="orange"
            />
            <Kpi
              icon={Users}
              label="Mão de obra"
              value={formatBRL(totais.maoDeObra)}
              tone="emerald"
              hint="diárias + serviços"
            />
            <Kpi
              icon={Receipt}
              label="Despesas"
              value={formatBRL(totais.despesas)}
              tone="violet"
              hint={totais.maquinas > 0 ? "despesas + máquinas" : undefined}
            />
          </div>

          {/* Busca */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                setorAberto ? `Buscar obra em ${setorAberto.nome}...` : "Buscar obra em todos os setores..."
              }
              className="pl-9"
              autoComplete="off"
            />
          </div>

          {!setorAberto && !emBusca ? (
            /* A TELA DOS SETORES: um cartão por fazenda, com quantas obras e
               quanto já custou. Toque e abrem as obras dela. */
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {setores.map((g) => (
                <SetorCard key={g.id} setor={g} onOpen={() => setLocalFiltro(g.id)} />
              ))}
            </div>
          ) : filtradas.length === 0 ? (
            <EmptyState icon={Search} text="Nada encontrado com esse filtro." />
          ) : setorAberto ? (
            /* DENTRO DO SETOR: só as obras dele */
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {filtradas.map((o) => (
                <SupplyObraCard key={o.id} obra={o} onOpen={() => setDetailObraId(o.id)} />
              ))}
            </div>
          ) : (
            /* BUSCA NA TELA DOS SETORES: o que achou, separado por setor */
            <div className="space-y-5">
              {grupos.map((g) => (
                <div key={g.id} className="space-y-2">
                  {/* Cabeçalho do local: o total da fazenda inteira, com nome —
                      sem o rótulo o número aparecia solto e ninguém sabia do
                      que ele era a soma */}
                  <div className="flex items-center justify-between gap-3 rounded-lg bg-sky-50/70 dark:bg-sky-950/20 border border-sky-100 dark:border-sky-900/40 px-3 py-2">
                    <p className="text-sm font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 min-w-0">
                      <MapPinned className="w-4 h-4 text-sky-500 flex-shrink-0" />
                      <span className="truncate">{g.nome}</span>
                      <span className="text-[11px] text-slate-400 font-normal flex-shrink-0">
                        {g.obras.length === 1 ? "1 obra" : `${g.obras.length} obras`}
                      </span>
                    </p>
                    <div className="text-right flex-shrink-0">
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 uppercase tracking-wide leading-none">
                        Gasto no local
                      </p>
                      <p className="text-sm font-bold text-slate-800 dark:text-slate-100 tabular-nums mt-0.5">
                        {formatBRL(g.total)}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {g.obras.map((o) => (
                      <SupplyObraCard
                        key={o.id}
                        obra={o}
                        onOpen={() => setDetailObraId(o.id)}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* Dialogs */}
      <SupplyObraDialog
        open={obraDialogOpen}
        onClose={() => setObraDialogOpen(false)}
        obra={editObra}
        locais={locais}
        presetLocalId={setorAberto && setorAberto.id !== SEM_LOCAL ? setorAberto.id : null}
      />
      <LocaisDialog
        open={locaisOpen}
        onClose={() => setLocaisOpen(false)}
        locais={locais}
        obras={obras}
      />
      <SupplyObraSectorsDialog
        open={sectorsOpen}
        onClose={() => setSectorsOpen(false)}
        obras={obras}
        sectors={sectors}
        servicos={servicos}
        colaboradores={colaboradores}
        presetObraId={sectorsObraId}
      />
      <SupplyObraDetailDialog
        open={!!detailObra}
        onClose={() => setDetailObraId(null)}
        obra={detailObra}
        sectors={sectors}
        fenceRuns={fenceRuns}
        servicos={servicos}
        onManageSectors={(o) => {
          // sai do detalhe direto para o cadastro — dois diálogos se atropelam
          setDetailObraId(null);
          openSectors(o.id);
        }}
        onEdit={(o) => {
          setDetailObraId(null);
          setEditObra(o);
          setObraDialogOpen(true);
        }}
        onDespesa={abrirDespesa}
        onMaterial={abrirMaterial}
        diasSemObra={diasSemObra.length}
        onDiariasSoltas={abrirSoltas}
      />
      {despesaObra && (
        <DespesaDialog
          open={despesaOpen}
          onClose={fecharDespesa}
          obraId={despesaObra.id}
          obraNome={despesaObra.name}
          despesa={editDespesa}
        />
      )}
      {materialObra &&
        (materialLinha ? (
          <CorrigirMaterialDialog
            open={materialOpen}
            onClose={fecharMaterial}
            obraNome={materialObra.name}
            linha={materialLinha}
            obras={obras}
          />
        ) : (
          <MaterialObraDialog
            open={materialOpen}
            onClose={fecharMaterial}
            obra={materialObra}
            items={supplyItems}
            sectors={sectors}
            categories={supplyCategories}
          />
        ))}
      <DiariasSemObraDialog
        open={soltasOpen}
        onClose={fecharSoltas}
        dias={diasSemObra}
        colaboradores={colaboradores}
        obras={obras}
        presetObraId={soltasObraId}
      />
    </div>
  );
}

/** Cartão de número do topo da lista. */
function Kpi({
  icon: Icon,
  label,
  value,
  tone,
  hint,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  tone: "produmar" | "orange" | "emerald" | "violet";
  /** Uma linha a mais dizendo de que o número é a soma. */
  hint?: string;
}) {
  const tones = {
    produmar: "bg-produmar-50 text-produmar-600 dark:bg-produmar-900/30 dark:text-produmar-400",
    orange: "bg-orange-50 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400",
    emerald: "bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400",
    violet: "bg-violet-50 text-violet-600 dark:bg-violet-900/30 dark:text-violet-400",
  }[tone];
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 flex flex-col items-center text-center gap-1">
      <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${tones}`}>
        <Icon className="w-4 h-4" />
      </div>
      <p className="text-sm font-bold text-slate-800 dark:text-slate-100 tabular-nums leading-none">
        {value}
      </p>
      <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">{label}</p>
      {hint && (
        <p className="text-[9px] text-slate-400 dark:text-slate-500 leading-tight">{hint}</p>
      )}
    </div>
  );
}
