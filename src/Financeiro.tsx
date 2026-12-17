import { useEffect, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { FileUp, Plus } from 'lucide-react'
import { brl, categories, groups, isEntry, monthNow, readImport, summarize, toCents } from './finance'
import type { Entry, FinanceMonth, ReadFinanceMonth } from './finance'
import { FormActions, Modal } from './ui'

function readLocal(financeKey:string) {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(financeKey) ?? '[]')
    if (!Array.isArray(value)) throw new Error()
    return { rows:value.filter((row):row is Entry=>isEntry(row)), error:value.some(x=>!isEntry(x)) ? 'Há registros inválidos no armazenamento local.' : '' }
  } catch {
    return { rows:[] as Entry[], error:'Não foi possível ler os lançamentos salvos neste navegador.' }
  }
}
const statusName = { previsto:'Previsto', pago:'Pago' }
const labelFor = (e: Pick<Entry,'category'|'label'|'cents'>) => JSON.stringify([e.category,e.label.toLocaleLowerCase('pt-BR'),e.cents])

export function Financeiro({scope,readMonth,readOnly=false}:{scope?:string;readMonth?:ReadFinanceMonth;readOnly?:boolean}) {
  const financeKey = 'estoquecontrol.financeiro.v1.' + (scope ?? 'local')
  const [local,setLocal] = useState(()=>readOnly ? { rows: [] as Entry[], error: '' } : readLocal(financeKey))
  const [month,setMonth] = useState(monthNow)
  const [draft,setDraft] = useState<Entry|null>(null)
  const [removing,setRemoving] = useState<Entry|null>(null)
  const [pending,setPending] = useState<ReturnType<typeof readImport>|null>(null)
  const [notice,setNotice] = useState('')
  const [error,setError] = useState('')
  const [source,setSource] = useState<'nuvem'|'local'>(readMonth||readOnly?'nuvem':'local')
  const [version,setVersion] = useState(0)
  const [remote,setRemote] = useState<{month:string;version:number;data?:FinanceMonth;failed?:boolean}>()
  const cloud=source==='nuvem'
  const snapshot=remote?.month===month && remote.version===version ? remote : undefined
  useEffect(()=>{
    if (!cloud || !readMonth) return
    const controller = new AbortController()
    readMonth(month,controller.signal).then(data=>{
      if (!controller.signal.aborted) setRemote({month,version,data})
    }).catch(()=>{
      if (!controller.signal.aborted) setRemote({month,version,failed:true})
    })
    return ()=>controller.abort()
  },[cloud,month,readMonth,version])
  const ready=!cloud || snapshot?.data?.autorizado===true
  const rows=cloud ? snapshot?.data?.lancamentos ?? [] : local.rows.filter(e=>e.month===month)
  const totals=summarize(rows)
  const duplicateCount=pending?.filter(e=>rows.some(r=>labelFor(r)===labelFor(e))).length??0
  const monthLabel=new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01T00:00:00Z'))

  function commit(next:Entry[], message:string) {
    try {
      localStorage.setItem(financeKey,JSON.stringify(next))
      setLocal({rows:next,error:''})
      setError('')
      setNotice(message)
      return true
    } catch {
      setError('O navegador não conseguiu salvar. Nenhum lançamento foi alterado.')
      return false
    }
  }
  function edit(e?:Entry) {
    setError('')
    setDraft(e ?? {id:crypto.randomUUID(),month,category:categories[0].name,label:'',cents:0,state:'previsto'})
  }
  function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values=new FormData(event.currentTarget)
    const item={...draft,label:String(values.get('label')??'').trim(),category:values.get('category'),cents:toCents(String(values.get('amount')??'')),state:values.get('state')}
    if (!isEntry(item)) { setError('Preencha a descrição e informe um valor positivo, como 150,00.'); return }
    const has=local.rows.some(r=>r.id===item.id)
    if(commit(has?local.rows.map(r=>r.id===item.id?item:r):[...local.rows,item],'Lançamento salvo.')) setDraft(null)
  }
  async function chooseFile(event:ChangeEvent<HTMLInputElement>) {
    const file=event.target.files?.[0]
    event.target.value=''
    if (!file) return
    setError('')
    try {
      if (file.size>128_000) throw new Error('Escolha um CSV de até 128 KB.')
      setPending(readImport(await file.text()))
    } catch(e) { setError(e instanceof Error?e.message:'Não foi possível ler o CSV.') }
  }
  function confirmImport() {
    if(!pending)return
    const existing=new Set(rows.map(labelFor))
    const items:Entry[]=[]
    for(const e of pending) {
      if(existing.has(labelFor(e))) continue
      existing.add(labelFor(e))
      items.push({...e,id:crypto.randomUUID(),month,state:'previsto'})
    }
    if(commit([...local.rows,...items],items.length ? items.length+' lançamento(s) importado(s) como previsto.' : 'Nenhum lançamento novo. Os valores já constam no mês.')) setPending(null)
  }

  return <div className="grid min-w-0 gap-4">
    <section className="panel flex flex-wrap items-end justify-between gap-3 p-4 sm:p-5" aria-label="Controles do financeiro">
      <label className="form-label">Mês de referência<input className="field" type="month" value={month} min="1900-01" max="2099-12" onChange={e=>{if(/^(19|20)\d\d-(0[1-9]|1[0-2])$/.test(e.target.value))setMonth(e.target.value)}} /></label>
      {readMonth && !readOnly && <label className="form-label">Origem<select className="field select" value={source} onChange={e=>{setSource(e.target.value==='local'?'local':'nuvem');setVersion(v=>v+1);setNotice('');setError('')}}><option value="nuvem">Supabase</option><option value="local">Neste navegador</option></select></label>}
      {cloud ? <button type="button" className="button button-secondary" onClick={()=>setVersion(v=>v+1)}>Atualizar financeiro</button> : <div className="flex flex-wrap gap-2">
        <label className="button button-secondary cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-600">
          <FileUp size={17} aria-hidden="true" /> Importar CSV <input className="sr-only" type="file" accept=".csv,text/csv" aria-label="Importar CSV" onChange={chooseFile}/>
        </label>
        <button type="button" className="button button-primary" onClick={()=>edit()}><Plus size={17} aria-hidden="true" /> Novo lançamento</button>
      </div>}
      <p className="basis-full text-xs text-slate-600">{cloud?'Lançamentos do Supabase, somente leitura. Não são misturados aos dados locais.':'Os lançamentos ficam só neste navegador, sem sincronização. Use um dispositivo de confiança.'}</p>
    </section>
    {!cloud && local.error && <p className="form-error" role="alert">{local.error}</p>}
    {error && !draft && !pending && !removing && <p className="form-error" role="alert">{error}</p>}
    <p className={notice?'text-sm text-slate-600':'sr-only'} role="status">{notice}</p>
    {cloud && !snapshot && <p role="status" className="panel p-4 text-sm">Consultando o financeiro no Supabase…</p>}
    {cloud && snapshot?.failed && <p role="alert" className="form-error">Não foi possível carregar os lançamentos. Tente atualizar o financeiro.</p>}
    {cloud && snapshot?.data?.autorizado===false && <p role="status" className="panel p-4 text-sm">Sua conta não tem acesso aos lançamentos do Supabase.</p>}
    {ready && <>
    <div className="grid grid-cols-2 gap-2 sm:gap-4 xl:grid-cols-5" aria-label="Resumo do mês">
      {([['Total lançado',totals.total],['Fixas',totals.fixed],['Variáveis',totals.variable],['Valor pago',totals.paid],['Valor previsto',totals.open]] as const).map(([label,value])=>
        <div key={label} className="panel min-w-0 p-3 sm:p-4"><p className="text-sm font-semibold text-slate-600">{label}</p><p className="mt-1 break-words text-lg font-bold tabular-nums sm:text-xl">{brl(value)}</p></div>)}
    </div>
    <div className="grid min-w-0 gap-4 lg:grid-cols-2">
      <figure className="panel min-w-0 p-4 sm:p-5">
        <figcaption className="font-bold">Fixas × variáveis</figcaption><p className="mt-1 text-xs text-slate-600">{monthLabel} · valores lançados</p>
        <Bars entries={[['Fixas',totals.fixed],['Variáveis',totals.variable]]} max={totals.total}/>
      </figure>
      <figure className="panel min-w-0 p-4 sm:p-5">
        <figcaption className="font-bold">Despesas por grupo</figcaption><p className="mt-1 text-xs text-slate-600">Do maior para o menor · valores lançados</p>
        <Bars entries={totals.byGroup} max={totals.byGroup[0]?.[1]??0}/>
      </figure>
    </div>
    <section className="panel min-w-0">
      <div className="panel-head"><div><h2>Lançamentos do mês</h2><p>{rows.length ? rows.length+' lançamento(s) em '+monthLabel+'.' : 'Ainda não há lançamentos neste mês.'}</p></div></div>
      {rows.length>0 && <ul className="divide-y divide-line border-t border-line">
        {[...rows].sort((a,b)=>b.cents-a.cents).map(e=><li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-5" key={e.id}>
          <div className="min-w-0 flex-1 basis-[9rem]"><p className="break-words text-sm font-semibold">{e.label}</p><p className="text-xs text-slate-600">{e.category}</p></div>
          <div className="text-right"><p className="text-sm font-bold tabular-nums">{brl(e.cents)}</p><p className="text-xs text-slate-600">{statusName[e.state]}</p></div>
          {!cloud && <button type="button" className="button button-small button-secondary" onClick={()=>edit(e)} aria-label={'Editar '+e.label}>Editar</button>}
        </li>)}
      </ul>}
    </section>
    </>}
    {draft && <Modal title={draft.cents?'Editar lançamento':'Novo lançamento'} close={()=>{setDraft(null);setError('')}}>
      <form className="grid gap-3" onSubmit={save}>
        <p className="text-xs text-slate-600">Referência: {monthLabel}. O status “Pago” deve ser usado só após confirmar a saída.</p>
        <label className="form-label">Descrição<input name="label" className="field" defaultValue={draft.label} maxLength={100} required /></label>
        <label className="form-label">Categoria<select name="category" className="field select" defaultValue={draft.category}>
          {groups.map(g=><optgroup key={g.key} label={g.key+' · '+(g.kind==='fixa'?'fixa':'variável')}>{g.labels.map(c=><option key={c}>{c}</option>)}</optgroup>)}
        </select></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="form-label">Valor (R$)<input name="amount" inputMode="decimal" className="field" required defaultValue={draft.cents?(draft.cents/100).toFixed(2).replace('.',','):''} placeholder="150,00" /></label>
          <label className="form-label">Situação<select name="state" className="field select" defaultValue={draft.state}><option value="previsto">Previsto</option><option value="pago">Pago</option></select></label>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="flex flex-wrap items-end justify-between gap-2">
          {draft.cents>0 && <button type="button" className="button button-secondary" onClick={()=>{setRemoving(draft);setDraft(null);setError('')}}>Excluir</button>}
          <div className="ml-auto"><FormActions submit="Salvar lançamento" close={()=>{setDraft(null);setError('')}}/></div>
        </div>
      </form>
    </Modal>}
    {removing && <Modal title="Excluir lançamento" close={()=>{setRemoving(null);setError('')}}>
      <form onSubmit={e=>{e.preventDefault();if(commit(local.rows.filter(r=>r.id!==removing.id),'Lançamento excluído.'))setRemoving(null)}}>
        <p className="mb-4 text-sm">Excluir {removing.label} ({brl(removing.cents)}) deste mês?</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <FormActions submit="Confirmar exclusão" close={()=>{setRemoving(null);setError('')}}/>
      </form>
    </Modal>}
    {pending && <Modal title="Revisar importação" close={()=>{setPending(null);setError('')}}>
      <form className="grid gap-3" onSubmit={e=>{e.preventDefault();confirmImport()}}>
        <p className="text-sm">Importar para <strong>{monthLabel}</strong> como <strong>previsto</strong>, sem marcar nenhum pagamento.</p>
        <ul className="max-h-64 divide-y divide-line overflow-auto rounded-lg border border-line">
          {pending.map((e,i)=><li className="flex flex-wrap justify-between gap-2 px-3 py-2 text-sm" key={i}><span className="break-words">{e.label}</span><strong>{brl(e.cents)}</strong></li>)}
        </ul>
        <p className="text-sm font-semibold">Total do arquivo: {brl(pending.reduce((sum,e)=>sum+e.cents,0))}</p>
        {duplicateCount>0 && <p className="text-xs text-slate-600">Lançamentos idênticos já existentes no mês serão ignorados.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <FormActions submit="Confirmar importação" close={()=>{setPending(null);setError('')}}/>
      </form>
    </Modal>}
  </div>
}

function Bars({entries,max}:{entries:[string,number][];max:number}) {
  if(max===0)return <p className="mt-4 text-sm text-slate-600">Sem lançamentos para este gráfico.</p>
  return <ul className="mt-4 space-y-3">{entries.map(([name,cents],i)=><li key={name}>
    <div className="flex flex-wrap justify-between gap-1 text-sm"><span>{name}</span><strong className="tabular-nums">{brl(cents)}</strong></div>
    <div className="mt-1 h-2 overflow-hidden rounded-full bg-brand-50" aria-hidden="true"><div className={i%2?'h-full rounded-full bg-amber-500':'h-full rounded-full bg-brand-700'} style={{width:(cents/max*100)+'%'}}/></div>
  </li>)}</ul>
}
