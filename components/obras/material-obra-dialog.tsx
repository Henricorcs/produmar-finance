"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { PackageOpen, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  LancadorDeMateriais,
  useLancadorDeMateriais,
} from "@/components/tecnico/lancador-de-materiais";
import { ItemDialog } from "@/components/almoxarifado/item-dialog";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  formatBRL,
  formatBRLInput,
  formatQty,
  localDateISO,
  parseMoney,
  upperKeepingCaret,
} from "@/lib/utils";
import { formatQtyInput, num, parseQty } from "@/components/almoxarifado/supply-shared";
import {
  createSupplyMovement,
  deleteSupplyMovement,
  updateSupplyMovement,
} from "@/app/(app)/almoxarifado/actions";
import type {
  SupplyCategory,
  SupplyItemWithStock,
  SupplyObraExtrato,
  SupplyObraSector,
  SupplyObraUsage,
} from "@/lib/types";

/** O que esta tela precisa saber de um material do estoque. */
interface ItemDoEstoque {
  id: string;
  name: string;
  unit: string;
  current_quantity: number;
}

interface Props {
  open: boolean;
  onClose: () => void;
  obra: SupplyObraUsage;
  /** O estoque com saldo — é dele que sai o material da obra. */
  items: SupplyItemWithStock[];
  /** Setores de TODAS as obras — o diálogo usa os desta como atalho. */
  sectors?: SupplyObraSector[];
  /** Categorias do Estoque — só para o cadastro rápido de material. */
  categories?: SupplyCategory[];
}

/**
 * MATERIAL USADO NA OBRA, lançado pelo chefe.
 *
 * O técnico avisa o material na tela dele, mas nem sempre ele avisa — e aí não
 * havia por onde lançar sem sair de Obras. Aqui o lançamento é o mesmo que ele
 * faz: um quadro só (material + quantidade), e cada material confirmado desce
 * para a lista de cima, onde dá para corrigir ou tirar antes de salvar.
 *
 * A diferença é que aqui NÃO é recado: cada linha vira uma SAÍDA do estoque na
 * hora, atrelada a esta obra — quem está lançando é quem daria a baixa.
 *
 * Faltou o material no cadastro? O "Cadastrar material" abre o mesmo cadastro
 * do Estoque por cima desta caixa: o item nasce com o saldo inicial e já entra
 * na lista, sem ter que sair da obra e voltar para dar a baixa.
 */
export function MaterialObraDialog({
  open,
  onClose,
  obra,
  items,
  sectors = [],
  categories = [],
}: Props) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [cadastroOpen, setCadastroOpen] = useState(false);
  const [person, setPerson] = useState("");
  const [destination, setDestination] = useState("");
  const [date, setDate] = useState(localDateISO());
  /**
   * O material recém-cadastrado, do jeito que foi digitado. Serve só até os
   * dados novos chegarem do servidor: sem isso a linha nasceria sem nome, e
   * quem acabou de cadastrar acharia que se perdeu.
   */
  const [criados, setCriados] = useState<ItemDoEstoque[]>([]);

  /** O estoque somado ao que acabou de nascer — o do servidor manda. */
  const todos = useMemo(() => {
    const map = new Map<string, ItemDoEstoque>();
    for (const c of criados) map.set(c.id, c);
    for (const i of items)
      map.set(i.id, {
        id: i.id,
        name: i.name,
        unit: i.unit,
        current_quantity: num(i.current_quantity),
      });
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [items, criados]);

  const itemById = useMemo(() => new Map(todos.map((i) => [i.id, i])), [todos]);

  const lancador = useLancadorDeMateriais({
    items: todos,
    saldoDe: (id) => itemById.get(id)?.current_quantity ?? 0,
  });

  useEffect(() => {
    if (!open) return;
    lancador.limpar();
    setCadastroOpen(false);
    setCriados([]);
    // quem toca a obra é quem costuma pegar o material — já vem preenchido
    setPerson(obra.responsavel_name ?? "");
    setDestination("");
    setDate(localDateISO());
    setError(null);
  }, [open, obra.responsavel_name]);

  const escolhidos = useMemo(
    () =>
      [...lancador.linhas.map((l) => l.itemId), lancador.quadro.itemId].filter(Boolean),
    [lancador.linhas, lancador.quadro.itemId]
  );

  /**
   * A lista que a caixa mostra: o que tem saldo, mais o que já foi escolhido e
   * o que acabou de ser cadastrado (esse pode nascer zerado, e sumir da lista
   * bem na hora seria o pior momento possível).
   */
  const paraEscolher = useMemo(
    () =>
      todos.filter(
        (i) =>
          i.current_quantity > 0 ||
          escolhidos.includes(i.id) ||
          criados.some((c) => c.id === i.id)
      ),
    [todos, escolhidos, criados]
  );

  /** Os setores desta obra — atalho para o "onde aplicou". */
  const obraSectors = useMemo(
    () => sectors.filter((s) => s.obra_id === obra.id && s.active !== false),
    [sectors, obra.id]
  );

  /** Cadastrou o material que faltava: ele já entra no quadro, sem procurar. */
  function itemCadastrado(
    itemId: string,
    criado: { name: string; unit: string; quantity: number }
  ) {
    setCriados((prev) => [
      ...prev,
      {
        id: itemId,
        name: criado.name,
        unit: criado.unit,
        current_quantity: criado.quantity,
      },
    ]);
    lancador.escolher(itemId);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const r = lancador.finalizar();
    if ("error" in r) return setError(r.error);
    const linhas = r.linhas;
    if (linhas.length === 0) return setError("Escolha o material que foi usado");
    if (!person.trim()) return setError("Diga quem pegou o material");

    startTransition(async () => {
      // uma saída por material — é assim que o Estoque e o extrato da obra
      // enxergam um separado do outro, igual ao lançamento avulso do Estoque
      const restantes = [...linhas];
      let lancados = 0;

      while (restantes.length > 0) {
        const l = restantes[0];
        const r = await createSupplyMovement({
          item_id: l.itemId,
          type: "saida",
          quantity: parseQty(l.quantity),
          person,
          destination,
          obra_id: obra.id,
          movement_date: date,
        });

        if (r && "error" in r) {
          // o que já entrou não pode entrar de novo: sai da lista, e o que
          // sobrou fica na tela para o chefe corrigir e tentar de novo
          lancador.setLinhas(restantes);
          const nome = itemById.get(l.itemId)?.name ?? "material";
          setError(
            lancados > 0
              ? `${lancados} ${
                  lancados === 1 ? "material lançado" : "materiais lançados"
                }, mas ${nome} falhou: ${r.error}`
              : (r.error ?? "Erro ao lançar o material")
          );
          return;
        }

        restantes.shift();
        lancados++;
      }

      onClose();
    });
  }

  return (
    <>
      <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 dark:text-slate-100 pr-8">
              <span className="w-7 h-7 rounded-lg bg-orange-50 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400 flex items-center justify-center flex-shrink-0">
                <PackageOpen className="w-4 h-4" />
              </span>
              Material usado
            </DialogTitle>
            <p className="text-[11px] text-slate-400">{obra.name}</p>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            <LancadorDeMateriais
              lancador={lancador}
              idPrefixo="mo"
              itensParaEscolher={paraEscolher}
              onCadastrar={() => setCadastroOpen(true)}
              tituloPicker="Qual material foi usado?"
              // o chefe VÊ saldo (o técnico não): é ele quem responde pelo estoque
              getHint={(i) =>
                `${formatQty(itemById.get(i.id)?.current_quantity ?? 0)} ${i.unit}`
              }
            />

            <div className="space-y-1.5">
              <Label htmlFor="mo_person">Quem pegou *</Label>
              <Input
                id="mo_person"
                value={person}
                onChange={(e) => setPerson(upperKeepingCaret(e))}
                placeholder="nome de quem retirou"
                autoCapitalize="characters"
                autoComplete="off"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="mo_destination">Onde aplicou</Label>
              {/* Os setores já cadastrados viram atalho: sem isso cada um
                  escreve o mesmo lugar de um jeito e nada soma junto */}
              {obraSectors.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {obraSectors.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() =>
                        setDestination((atual) => (atual === s.name ? "" : s.name))
                      }
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                        destination === s.name
                          ? "bg-produmar-600 border-produmar-600 text-white"
                          : "bg-white border-slate-200 text-slate-600 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-300"
                      }`}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
              )}
              <Input
                id="mo_destination"
                value={destination}
                onChange={(e) => setDestination(upperKeepingCaret(e))}
                placeholder="em que pedaço da obra foi (opcional)"
                autoCapitalize="characters"
                autoComplete="off"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="mo_date">Dia</Label>
              <Input
                id="mo_date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>

            {error && (
              <p className="text-sm text-red-600 bg-red-50 px-3 py-2 rounded-lg border border-red-100 dark:bg-red-950/30 dark:border-red-900/40 dark:text-red-400">
                {error}
              </p>
            )}

            <p className="text-[11px] text-slate-400 dark:text-slate-500">
              Isto dá baixa no estoque na hora e entra no custo desta obra — não é
              recado esperando conferência, como o do encarregado de obra.
            </p>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? "Lançando..." : "Lançar material"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* O cadastro do Estoque, aberto por cima: o material que faltava nasce
          aqui mesmo e já entra na lista, sem ida e volta até o outro módulo */}
      <ItemDialog
        open={cadastroOpen}
        onClose={() => setCadastroOpen(false)}
        item={null}
        categories={categories}
        onCreated={itemCadastrado}
      />
    </>
  );
}

/**
 * CORRIGIR UM MATERIAL JÁ LANÇADO na obra — baixou 10 e eram 8, errou quem
 * pegou, errou o dia.
 *
 * Mexer na quantidade mexe no estoque: o que muda é só a DIFERENÇA, então
 * aumentar só passa se o que falta ainda estiver na prateleira. Trocar o
 * material em si não tem por aqui — para isso apaga e lança de novo, senão o
 * histórico do estoque passa a contar outra história.
 */
export function CorrigirMaterialDialog({
  open,
  onClose,
  obraNome,
  linha,
  obras = [],
}: {
  open: boolean;
  onClose: () => void;
  obraNome: string;
  /** A linha do extrato, que é uma saída de estoque (v_supply_obra_extrato). */
  linha: SupplyObraExtrato;
  /** As obras para onde a baixa pode passar, quando foi lançada na errada. */
  obras?: SupplyObraUsage[];
}) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  /** A obra que paga este material — trocar corrige baixa lançada na obra errada. */
  const [obraId, setObraId] = useState(linha.obra_id);
  const trocouObra = obraId !== linha.obra_id;
  // obra encerrada não aparece para escolher, a não ser a que já está na baixa
  const obrasParaEscolher = useMemo(
    () => obras.filter((o) => o.active || o.id === linha.obra_id),
    [obras, linha.obra_id]
  );
  const obraNova = obras.find((o) => o.id === obraId) ?? null;

  const [quantity, setQuantity] = useState("");
  const [person, setPerson] = useState("");
  const [destination, setDestination] = useState("");
  const [date, setDate] = useState(localDateISO());
  /**
   * O que o chefe digitou: o preço de uma unidade OU o valor total — o outro
   * sai da conta. `null` = não mexeu no valor: o lançamento fica como estava.
   */
  const [editado, setEditado] = useState<{ campo: "preco" | "total"; texto: string } | null>(
    null
  );

  /** O preço de uma unidade que a obra está pagando hoje neste lançamento. */
  const precoAtual = num(linha.quantity) > 0 ? num(linha.value) / num(linha.quantity) : 0;

  useEffect(() => {
    if (!open) return;
    setEditado(null);
    setObraId(linha.obra_id);
    setQuantity(String(num(linha.quantity)).replace(".", ","));
    setPerson(linha.person ?? "");
    setDestination(linha.detail ?? "");
    setDate(linha.entry_date ?? localDateISO());
    setError(null);
  }, [open, linha]);

  /**
   * Preço e total andam juntos. Quem sabe o total da nota digita o total e o
   * preço sai dele (arredondado em centavos, que é como o banco guarda).
   */
  const valores = (() => {
    const qtd = parseQty(quantity);
    if (!editado) return { preco: precoAtual, total: qtd * precoAtual };
    const v = parseMoney(editado.texto);
    if (editado.campo === "preco") return { preco: v, total: qtd * v };
    const unit = qtd > 0 ? Math.round((v / qtd) * 100) / 100 : 0;
    return { preco: unit, total: v };
  })();
  const totalGravado = Math.round(parseQty(quantity) * valores.preco * 100) / 100;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const qtd = parseQty(quantity);
    if (qtd <= 0) return setError("Informe quanto foi usado");
    if (!obraId) return setError("Escolha a obra");
    const novoPreco = editado === null ? undefined : valores.preco || null;

    startTransition(async () => {
      const r = await updateSupplyMovement(linha.id, {
        quantity: qtd,
        person,
        destination,
        movement_date: date,
        unit_cost: novoPreco,
        ...(trocouObra ? { obra_id: obraId } : {}),
      });
      if (r && "error" in r) {
        setError(r.error ?? "Erro ao corrigir");
        return;
      }
      onClose();
    });
  }

  function handleDelete() {
    if (
      !confirm(
        `Apagar a baixa de ${formatQty(num(linha.quantity))} ${linha.unit ?? ""} de ${
          linha.description
        }? O material volta para o estoque.`
      )
    )
      return;
    startTransition(async () => {
      const r = await deleteSupplyMovement(linha.id);
      if (r && "error" in r) {
        setError(r.error ?? "Erro ao apagar");
        return;
      }
      onClose();
    });
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 dark:text-slate-100 pr-8">
            <span className="w-7 h-7 rounded-lg bg-orange-50 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400 flex items-center justify-center flex-shrink-0">
              <PackageOpen className="w-4 h-4" />
            </span>
            Corrigir material
          </DialogTitle>
          <p className="text-[11px] text-slate-400">
            {linha.description} · {obraNome}
          </p>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {obrasParaEscolher.length > 1 && (
            <div className="space-y-1.5">
              <Label>Obra</Label>
              <SearchableSelect
                items={obrasParaEscolher}
                value={obraId}
                onChange={setObraId}
                getId={(o) => o.id}
                getLabel={(o) => o.name}
                renderItem={(o) => (
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <span className="truncate">{o.name}</span>
                    {o.local_name && (
                      <span className="text-[10px] text-slate-400 flex-shrink-0 truncate max-w-[7rem]">
                        {o.local_name}
                      </span>
                    )}
                  </div>
                )}
                placeholder="Toque para escolher a obra..."
                searchPlaceholder="Buscar obra..."
                telaCheia
                titulo="Passar para a obra"
                lembrarRecentes="obras"
                getDetalhe={(o) => o.local_name}
                emptyMessage="Nenhuma obra cadastrada"
              />
              <p
                className={`text-[11px] ${
                  trocouObra
                    ? "text-amber-600 dark:text-amber-400 font-medium"
                    : "text-slate-400"
                }`}
              >
                {trocouObra && obraNova
                  ? `Sai de ${obraNome} e passa para ${obraNova.name}. O estoque não muda — só a obra que paga.`
                  : "Lançou na obra errada? Troque aqui — o estoque não muda."}
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="cm_qty">
              Quantidade{linha.unit ? ` (${linha.unit})` : ""} *
            </Label>
            <Input
              id="cm_qty"
              value={quantity}
              onChange={(e) => setQuantity(formatQtyInput(e.target.value))}
              placeholder="0"
              inputMode="decimal"
              className="tabular-nums text-lg font-semibold"
              autoComplete="off"
            />
            <p className="text-[11px] text-slate-400 tabular-nums">
              Estava {formatQty(num(linha.quantity))} {linha.unit ?? ""}. Diminuir devolve
              o material ao estoque; aumentar tira mais de lá.
            </p>
          </div>

          {/* O valor na obra vinha sempre do custo médio do material, sem
              onde corrigir. Agora o lançamento pode ter o preço dele. */}
          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="cm_preco">Preço por {linha.unit ?? "un"} (R$)</Label>
                <Input
                  id="cm_preco"
                  value={
                    editado?.campo === "preco"
                      ? editado.texto
                      : valores.preco > 0
                        ? formatBRLInput(valores.preco)
                        : ""
                  }
                  onChange={(e) =>
                    setEditado({ campo: "preco", texto: formatBRLInput(e.target.value) })
                  }
                  placeholder="0,00"
                  inputMode="decimal"
                  className="tabular-nums"
                  autoComplete="off"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cm_total">Valor total (R$)</Label>
                <Input
                  id="cm_total"
                  value={
                    editado?.campo === "total"
                      ? editado.texto
                      : valores.total > 0
                        ? formatBRLInput(valores.total)
                        : ""
                  }
                  onChange={(e) =>
                    setEditado({ campo: "total", texto: formatBRLInput(e.target.value) })
                  }
                  placeholder="0,00"
                  inputMode="decimal"
                  className="tabular-nums font-semibold"
                  autoComplete="off"
                />
              </div>
            </div>
            <p className="text-[11px] text-slate-400 tabular-nums">
              {editado && !parseMoney(editado.texto)
                ? "Em branco, volta a valer o custo médio do material."
                : editado?.campo === "total" &&
                    Math.abs(totalGravado - valores.total) >= 0.005
                  ? `Não divide exato: fica ${formatBRL(valores.preco)} cada, ${formatBRL(totalGravado)} no total.`
                  : "Digite o preço ou o total — o outro se ajusta. Muda só este lançamento."}
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cm_person">Quem pegou</Label>
            <Input
              id="cm_person"
              value={person}
              onChange={(e) => setPerson(upperKeepingCaret(e))}
              placeholder="nome de quem retirou"
              autoCapitalize="characters"
              autoComplete="off"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cm_destination">Onde aplicou</Label>
            <Input
              id="cm_destination"
              value={destination}
              onChange={(e) => setDestination(upperKeepingCaret(e))}
              placeholder="em que pedaço da obra foi (opcional)"
              autoCapitalize="characters"
              autoComplete="off"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cm_date">Dia</Label>
            <Input
              id="cm_date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>

          {error && (
            <p className="text-sm text-red-600 bg-red-50 px-3 py-2 rounded-lg border border-red-100 dark:bg-red-950/30 dark:border-red-900/40 dark:text-red-400">
              {error}
            </p>
          )}

          <p className="text-[11px] text-slate-400 dark:text-slate-500">
            Errou o material em si? Apague aqui e lance o certo — trocar por outro
            deixaria o histórico do estoque contando outra história.
          </p>

          <DialogFooter>
            <button
              type="button"
              onClick={handleDelete}
              disabled={isPending}
              aria-label="Apagar a baixa deste material"
              className="h-10 px-4 rounded-md border border-red-200 text-red-600 text-sm font-medium hover:bg-red-50 dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-950/30 transition-colors mr-auto"
            >
              <Trash2 className="w-4 h-4 inline" />
            </button>
            <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
              Cancelar
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? "Salvando..." : "Salvar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
