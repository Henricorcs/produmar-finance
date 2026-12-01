"use client";

import { useMemo, useState, useTransition } from "react";
import { Check, ChevronDown, ChevronRight, Loader2, Syringe, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn, formatDate, localDateISO } from "@/lib/utils";
import {
  desfazerVacinasDoAlerta,
  vacinarPeloAlerta,
  type VacinaDoAlerta,
} from "@/app/(app)/animais/actions";
import { idadeComDias, youngNoun } from "./animal-shared";
import type { AnimalWithInfo } from "@/lib/types";

/** Uma linha da view v_animal_vacina_alerta (migration 156). */
export interface VacinaAlertaLinha {
  animal_id: string;
  vacina: VacinaDoAlerta;
  /** Última dose (só nas anuais; vazio = nunca tomou). */
  ultima: string | null;
  /** Quando a dose do ano vence (última + 12 meses). */
  vence_em: string | null;
}

/** A ordem e o texto de cada vacina no alerta. */
const VACINAS: { value: VacinaDoAlerta; label: string; regra: string }[] = [
  { value: "brucelose", label: "Brucelose", regra: "fêmeas de 3 a 8 meses" },
  { value: "clostridiose", label: "Clostridiose", regra: "anual" },
  { value: "raiva", label: "Raiva", regra: "anual" },
  { value: "leptospirose", label: "Leptospirose", regra: "anual" },
];

interface Props {
  /** As linhas do alerta (a view já traz só bovino ativo). */
  linhas: VacinaAlertaLinha[];
  /** O rebanho da escolha do menu (tipo e raça) — só ativos. */
  animals: AnimalWithInfo[];
  /** Abre a lista já aberta (vem do sino: /animais?vacinas=1). */
  abertoInicial?: boolean;
  /** Abre a ficha do animal. */
  onAbrir: (id: string) => void;
}

/** Sexo e fase em minúscula: "bezerra", "vaca", "boi"... */
function quem(a: AnimalWithInfo): string {
  if (a.category === "bezerro") return youngNoun(a.species, a.sex);
  return a.sex === "femea" ? "fêmea" : "macho";
}

/**
 * ALERTA DE VACINAS — no mesmo molde do alerta de desmame. O dono pediu:
 * brucelose nas fêmeas de 3 a 8 meses, e o aviso da data da vacina anual de
 * clostridiose, raiva e leptospirose. A regra mora na view do banco (156);
 * aqui é a lista por vacina, com o "Vacinado" que grava a dose e tira o
 * animal do alerta.
 */
export function VacinaAlerta({ linhas, animals, abertoInicial = false, onAbrir }: Props) {
  const [aberto, setAberto] = useState(abertoInicial);
  /** Qual vacina está aberta dentro do alerta. */
  const [vacinaAberta, setVacinaAberta] = useState<VacinaDoAlerta | null>(null);
  const [dia, setDia] = useState(() => localDateISO());
  const [gravando, setGravando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  /** O que acabou de ser gravado — para dar para desfazer o toque errado. */
  const [ultimo, setUltimo] = useState<{ ids: string[]; texto: string; dia: string } | null>(null);
  const [, startTransition] = useTransition();
  const hoje = localDateISO();

  /** Cada vacina com os animais dela (só os da escolha do menu). */
  const grupos = useMemo(() => {
    const porId = new Map(animals.map((a) => [a.id, a]));
    return VACINAS.map((v) => {
      const itens = linhas
        .filter((l) => l.vacina === v.value)
        .map((l) => ({ linha: l, animal: porId.get(l.animal_id) }))
        .filter((x): x is { linha: VacinaAlertaLinha; animal: AnimalWithInfo } => !!x.animal)
        // vencidas primeiro (pela data), depois as que nunca tomaram, pelo número
        .sort((a, b) => {
          const va = a.linha.vence_em ?? "";
          const vb = b.linha.vence_em ?? "";
          if (va !== vb) {
            if (!va) return 1;
            if (!vb) return -1;
            return va.localeCompare(vb);
          }
          return a.animal.tag.localeCompare(b.animal.tag, "pt-BR", { numeric: true });
        });
      return { ...v, itens };
    }).filter((g) => g.itens.length > 0);
  }, [linhas, animals]);

  const total = grupos.reduce((s, g) => s + g.itens.length, 0);
  if (total === 0 && !ultimo && !erro) return null;

  function vacinar(ids: string[], vacina: VacinaDoAlerta, texto: string, chave: string) {
    setErro(null);
    const quando = dia;
    setGravando(chave);
    startTransition(async () => {
      const r = await vacinarPeloAlerta(ids, vacina, quando);
      setGravando(null);
      if (!r || "error" in r) {
        setErro(r?.error ?? "Erro ao gravar a vacina");
        return;
      }
      setUltimo({ ids: r.ids, texto, dia: quando });
    });
  }

  function desfazer() {
    if (!ultimo) return;
    setErro(null);
    setGravando("desfazer");
    const ids = ultimo.ids;
    startTransition(async () => {
      const r = await desfazerVacinasDoAlerta(ids);
      setGravando(null);
      if (r && "error" in r) {
        setErro(r.error ?? "Erro ao desfazer");
        return;
      }
      setUltimo(null);
    });
  }

  return (
    <div className="rounded-2xl border border-sky-200 bg-sky-50 overflow-hidden dark:border-sky-900/50 dark:bg-sky-950/30">
      {total > 0 && (
        <button
          type="button"
          onClick={() => setAberto((v) => !v)}
          className="w-full flex items-center gap-2 min-h-[48px] px-3 py-2 text-sm font-medium text-sky-800 dark:text-sky-300 active:bg-sky-100/60 dark:active:bg-sky-900/30"
        >
          <Syringe className="w-5 h-5 flex-shrink-0" />
          <span className="flex-1 text-left">
            {total} {total === 1 ? "vacina para dar" : "vacinas para dar"}
            <span className="block text-xs font-normal opacity-80">
              {grupos.map((g) => `${g.label} ${g.itens.length}`).join(" · ")}
            </span>
          </span>
          {aberto ? (
            <ChevronDown className="w-4 h-4 flex-shrink-0" />
          ) : (
            <ChevronRight className="w-4 h-4 flex-shrink-0" />
          )}
        </button>
      )}

      {aberto && total > 0 && (
        <div className="border-t border-sky-200 bg-white dark:border-sky-900/50 dark:bg-slate-900">
          <label className="flex items-center justify-between gap-3 px-3 py-2 border-b border-slate-100 dark:border-slate-800 text-sm text-slate-600 dark:text-slate-300">
            Dia da vacina
            <input
              type="date"
              value={dia}
              max={hoje}
              onChange={(e) => setDia(e.target.value || localDateISO())}
              className="h-10 rounded-lg border border-slate-200 bg-slate-50 px-2 text-base text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </label>

          <div className="divide-y divide-slate-200 dark:divide-slate-700">
            {grupos.map((g) => {
              const n = g.itens.length;
              const abertaAqui = vacinaAberta === g.value || grupos.length === 1;
              return (
                <div key={g.value}>
                  <button
                    type="button"
                    onClick={() => setVacinaAberta(abertaAqui ? null : g.value)}
                    className="w-full flex items-center gap-2 min-h-[48px] px-3 text-left active:bg-slate-50 dark:active:bg-slate-800/60"
                  >
                    <span className="flex-1">
                      <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                        {g.label}
                      </span>
                      <span className="ml-1.5 text-xs text-slate-400">{g.regra}</span>
                    </span>
                    <span className="text-sm font-bold tabular-nums text-sky-700 dark:text-sky-400">
                      {n}
                    </span>
                    {abertaAqui ? (
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-slate-400" />
                    )}
                  </button>

                  {abertaAqui && (
                    <>
                      <ul className="divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-800 dark:border-slate-800">
                        {g.itens.map(({ linha, animal: a }) => {
                          const vencida = !!linha.vence_em && linha.vence_em < hoje;
                          const chave = `${g.value}|${a.id}`;
                          return (
                            <li key={a.id} className="flex items-center gap-2 px-3 py-2.5">
                              <button
                                type="button"
                                onClick={() => onAbrir(a.id)}
                                className="flex-1 min-w-0 text-left"
                              >
                                <p className="text-base font-semibold text-slate-800 dark:text-slate-100">
                                  Nº {a.tag}
                                  <span className="ml-1.5 text-xs font-normal text-slate-400 dark:text-slate-500">
                                    {quem(a)}
                                  </span>
                                </p>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                  {a.birth_date ? idadeComDias(a.birth_date, a.age_months) : "sem data de nascimento"}
                                  {g.value !== "brucelose" &&
                                    (linha.ultima ? (
                                      <span className={cn(vencida && "font-semibold text-red-600 dark:text-red-400")}>
                                        {" · "}
                                        {vencida ? "venceu" : "vence"} em {formatDate(linha.vence_em!)}
                                      </span>
                                    ) : (
                                      <span className="font-semibold text-red-600 dark:text-red-400">
                                        {" · "}nunca tomou
                                      </span>
                                    ))}
                                </p>
                              </button>
                              <Button
                                type="button"
                                variant="outline"
                                disabled={gravando !== null}
                                onClick={() =>
                                  vacinar([a.id], g.value, `Nº ${a.tag} vacinado contra ${g.label.toLowerCase()}`, chave)
                                }
                                className="h-11 px-3 flex-shrink-0"
                              >
                                {gravando === chave ? (
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                  <Check className="w-4 h-4" />
                                )}
                                Vacinado
                              </Button>
                            </li>
                          );
                        })}
                      </ul>

                      {n > 1 && (
                        <div className="px-3 py-2 border-t border-slate-100 dark:border-slate-800">
                          <Button
                            type="button"
                            variant="outline"
                            disabled={gravando !== null}
                            onClick={() => {
                              if (
                                !confirm(
                                  `Marcar ${g.label.toLowerCase()} em ${n} animais no dia ${formatDate(dia)}?`
                                )
                              )
                                return;
                              vacinar(
                                g.itens.map((x) => x.animal.id),
                                g.value,
                                `${n} animais vacinados contra ${g.label.toLowerCase()}`,
                                `todos|${g.value}`
                              );
                            }}
                            className="w-full h-11"
                          >
                            {gravando === `todos|${g.value}` && <Loader2 className="w-4 h-4 animate-spin" />}
                            Vacinado em todos ({n})
                          </Button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {(ultimo || erro) && (
        <div
          className={cn(
            "flex items-center gap-2 px-3 py-2 text-sm border-t",
            erro
              ? "border-red-200 bg-red-50 text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400"
              : "border-sky-200 bg-white text-slate-600 dark:border-sky-900/50 dark:bg-slate-900 dark:text-slate-300"
          )}
        >
          <span className="flex-1">
            {erro ?? `${ultimo?.texto} em ${formatDate(ultimo?.dia ?? dia)}.`}
          </span>
          {!erro && ultimo && (
            <button
              type="button"
              onClick={desfazer}
              disabled={gravando !== null}
              className="flex items-center gap-1 min-h-[40px] px-2 font-medium text-produmar-700 dark:text-produmar-400"
            >
              {gravando === "desfazer" ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Undo2 className="w-4 h-4" />
              )}
              Desfazer
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setUltimo(null);
              setErro(null);
            }}
            className="min-h-[40px] px-2 text-slate-400"
            aria-label="Fechar aviso"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
