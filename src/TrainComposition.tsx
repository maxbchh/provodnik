import { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2, Link2, RotateCcw, TrainFront, Users, ArrowUp, ArrowDown, RefreshCw } from 'lucide-react';
import { supabase } from './supabase';

type Conductor = { id: string; name: string };
type PracticeDay = { id: string; practice_date: string };
type PracticeAssignment = { id: string; practice_day_id: string; wagon_no: number; slot: number; conductor_id: string };
type Composition = { id: string; title: string; created_at: string; direction: 'forward' | 'reverse'; practice_day_id: string | null };
type Wagon = {
  id: string; composition_id: string; wagon_number: number; orientation: '6-1' | '1-6';
  conductor_id: string | null; sort_order: number; inventory_number: string | null;
  condition_status: 'эксплуатируется' | 'не эксплуатируется' | 'ремонт' | 'списан';
};
type Seat = { wagon_id: string; seat_no: number; occupied: boolean; updated_at: string };
type Props = { currentUserId: string; isLnp: boolean; conductorId: string | null; conductors: Conductor[]; standaloneWagonId?: string | null };

const TOP_A = [1,4,6,8,10,12,14,16,18,20];
const TOP_B = [2,3,5,7,9,11,13,15,17,19];
const BOTTOM_A = [43,41,39,37,35,33,31,29,27,25,23];
const BOTTOM_B = [42,40,38,36,34,32,30,28,26,24,22,21];
const ALL_SEATS = Array.from({ length: 43 }, (_, index) => index + 1);
const todayLocal = () => {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
};
const formatPracticeDate = (value: string) => new Date(value + 'T12:00:00').toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric'});
const conditionOptions: Wagon['condition_status'][] = ['эксплуатируется','не эксплуатируется','ремонт','списан'];

function WagonDiagram({ wagon, seats, canEdit, canRotate, onToggle, onReverse, trainReversed = false }: {
  wagon: Wagon; seats: Seat[]; canEdit: boolean; canRotate: boolean;
  onToggle: (seat: number) => void; onReverse: () => void; trainReversed?: boolean;
}) {
  const occupied = new Set(seats.filter(item => item.occupied).map(item => item.seat_no));
  const flipped = (wagon.orientation === '1-6') !== trainReversed;
  const seat = (number: number) => <button key={number} type="button"
    className={'train-seat '+(occupied.has(number)?'is-occupied':'')}
    aria-label={'Место '+number+(occupied.has(number)?', занято':', свободно')}
    aria-pressed={occupied.has(number)} disabled={!canEdit} onClick={()=>onToggle(number)}><span className="train-seat-number">{number}</span></button>;
  const free=43-occupied.size;
  const kind=wagon.wagon_number===3?'ШТАБНОЙ · БУМАЖНЫЕ БИЛЕТЫ':wagon.wagon_number<=3?'БУМАЖНЫЕ БИЛЕТЫ':wagon.wagon_number<=6?'ЭЛЕКТРОННЫЕ БИЛЕТЫ':'ДОПОЛНИТЕЛЬНЫЙ ВАГОН';
  return <section className="train-wagon-card">
    <div className="train-wagon-head">
      <div className="train-wagon-title">
        <span className="train-wagon-kicker">ПВ48-051 · {kind}</span>
        <strong>Вагон № {wagon.wagon_number}</strong>
        <span className={'train-wagon-condition '+(wagon.condition_status==='эксплуатируется'?'is-active':wagon.condition_status==='ремонт'?'is-repair':'is-inactive')}>{wagon.condition_status||'эксплуатируется'}</span>
      </div>
      <div className="train-wagon-live"><b>{occupied.size}</b><span>занято</span><i/><b>{free}</b><span>свободно</span></div>
      {canRotate&&<button type="button" className="secondary train-reverse-icon" onClick={onReverse} title="Развернуть вагон: верх ↔ низ" aria-label="Развернуть вагон сверху вниз"><RotateCcw size={15}/></button>}
    </div>
    <div className="train-wagon-portrait">
      <div className={'train-wagon-layout train-wagon-horizontal '+(flipped?'is-flipped':'')}>
      <div className="train-wagon-rotated">
      <div className="train-upper-deck">
        <div className="train-conductor-zone">
          <span className="train-conductor-label"><span className="train-conductor-label-text">ПРОВОДНИК</span></span>
          <span className="train-conductor-symbol">×</span>
        </div>
        <div className="train-upper-seats">
          <div className="train-seat-row">{TOP_A.map(seat)}</div>
          <div className="train-seat-row">{TOP_B.map(seat)}</div>
        </div>
      </div>
      <div className="train-window-deck">
        {Array.from({length:6},(_,i)=><div className="train-window" key={i}><b className="train-window-number">{i+1}</b></div>)}
      </div>
      <div className="train-lower-deck">
        <div className="train-seat-row train-lower-top">{BOTTOM_A.map(seat)}<span className="train-seat-empty" aria-hidden="true"/></div>
        <div className="train-seat-row train-lower-bottom">{BOTTOM_B.map(seat)}</div>
      </div>
      </div>
      </div>
    </div>
    <div className="train-wagon-legend">
      <span><i className="train-legend-free"/> Свободно</span>
      <span><i className="train-legend-busy"/> Занято</span>
      <small>{canEdit?'Нажми на номер места, чтобы занять или освободить его':'Отметки доступны назначенным на эту дату проводникам и ЛНП'}</small>
    </div>
  </section>;
}

export default function TrainComposition({currentUserId,isLnp,conductorId,conductors,standaloneWagonId=null}:Props){
  const [compositions,setCompositions]=useState<Composition[]>([]);
  const [selectedComposition,setSelectedComposition]=useState('');
  const [wagons,setWagons]=useState<Wagon[]>([]);
  const [seats,setSeats]=useState<Seat[]>([]);
  const [practiceDays,setPracticeDays]=useState<PracticeDay[]>([]);
  const [practiceAssignments,setPracticeAssignments]=useState<PracticeAssignment[]>([]);
  const [selectedPracticeDayId,setSelectedPracticeDayId]=useState('');
  const [wagonNumber,setWagonNumber]=useState('');
  const [wagonInventory,setWagonInventory]=useState('');
  const [wagonCondition,setWagonCondition]=useState<Wagon['condition_status']>('эксплуатируется');
  const [compositionTitle,setCompositionTitle]=useState('Состав поезда');
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [syncing,setSyncing]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [clockDate,setClockDate]=useState(todayLocal());

  const load=useCallback(async()=>{
    setLoading(true);setError('');
    try{
      const [cr,wr,sr,dr,ar]=await Promise.all([
        supabase.from('train_compositions').select('id,title,created_at,direction,practice_day_id').order('created_at',{ascending:true}),
        supabase.from('train_wagons').select('id,composition_id,wagon_number,orientation,conductor_id,sort_order,inventory_number,condition_status').order('sort_order',{ascending:true}),
        supabase.from('train_seats').select('wagon_id,seat_no,occupied,updated_at'),
        supabase.from('practice_days').select('id,practice_date').order('practice_date',{ascending:true}),
        supabase.from('practice_assignments').select('id,practice_day_id,wagon_no,slot,conductor_id')
      ]);
      const failed=[cr,wr,sr,dr,ar].find(x=>x.error);
      if(failed?.error)throw failed.error;
      const nextDays=(dr.data||[]) as PracticeDay[];
      setCompositions((cr.data||[]) as Composition[]);
      setWagons((wr.data||[]) as Wagon[]);
      setSeats((sr.data||[]) as Seat[]);
      setPracticeDays(nextDays);
      setPracticeAssignments((ar.data||[]) as PracticeAssignment[]);
      const today=todayLocal();
      const defaultDay=nextDays.find(d=>d.practice_date===today) || (isLnp?nextDays.find(d=>d.practice_date>=today):undefined);
      setSelectedPracticeDayId(previous=>previous&&nextDays.some(d=>d.id===previous&&d.practice_date>=today)?previous:(defaultDay?.id||''));
      const linked=((cr.data||[]) as Composition[]).find((item:Composition)=>item.practice_day_id===(defaultDay?.id||''));
      if(linked){setSelectedComposition(previous=>previous&&((cr.data||[]) as Composition[]).some(x=>x.id===previous&&x.practice_day_id===defaultDay?.id)?previous:linked.id);setCompositionTitle(linked.title);}
      else if(!defaultDay){setSelectedComposition('');}
    }catch(e){setError('Не удалось загрузить состав: '+((e as Error).message||'ошибка'));}
    finally{setLoading(false);}
  },[isLnp]);

  useEffect(()=>{void load();},[load]);

  useEffect(()=>{
    const timer=window.setInterval(()=>setClockDate(todayLocal()),15000);
    return()=>window.clearInterval(timer);
  },[]);

  useEffect(()=>{
    const channel=supabase.channel('train-practice-live-'+(standaloneWagonId||selectedPracticeDayId||'all'))
      .on('postgres_changes',{event:'*',schema:'public',table:'train_wagons'},payload=>{
        const row=(payload.new||payload.old) as Wagon;
        if(!row?.id)return;
        setWagons(previous=>payload.eventType==='DELETE'?previous.filter(x=>x.id!==row.id):[...previous.filter(x=>x.id!==row.id),row]);
      })
      .on('postgres_changes',{event:'*',schema:'public',table:'train_seats'},payload=>{
        const row=(payload.new||payload.old) as Seat;
        if(!row?.wagon_id)return;
        setSeats(previous=>payload.eventType==='DELETE'?previous.filter(x=>!(x.wagon_id===row.wagon_id&&x.seat_no===row.seat_no)):[...previous.filter(x=>!(x.wagon_id===row.wagon_id&&x.seat_no===row.seat_no)),row]);
      })
      .on('postgres_changes',{event:'*',schema:'public',table:'practice_assignments'},payload=>{
        const row=(payload.new||payload.old) as PracticeAssignment;
        if(!row?.id)return;
        setPracticeAssignments(previous=>payload.eventType==='DELETE'?previous.filter(x=>x.id!==row.id):[...previous.filter(x=>x.id!==row.id),row]);
      })
      .on('postgres_changes',{event:'*',schema:'public',table:'practice_days'},()=>{void load();})
      .on('postgres_changes',{event:'*',schema:'public',table:'train_compositions'},()=>{void load();}).subscribe();
    return()=>{void supabase.removeChannel(channel);};
  },[selectedPracticeDayId,standaloneWagonId,load]);

  const today=todayLocal();
  const selectedDay=practiceDays.find(day=>day.id===selectedPracticeDayId)||null;
  const currentDay=practiceDays.find(day=>day.practice_date===today)||null;
  const activeDayId=isLnp?selectedPracticeDayId:(currentDay?.id||'');
  const selectedTrain=compositions.find(item=>item.id===selectedComposition&&item.practice_day_id===activeDayId);
  const trainReversed=selectedTrain?.direction==='reverse';
  const dayAssignments=practiceAssignments.filter(item=>item.practice_day_id===activeDayId);
  const myWagonNumbers=new Set(dayAssignments.filter(item=>item.conductor_id===conductorId).map(item=>item.wagon_no));
  const baseWagons=wagons.filter(item=>item.composition_id===selectedComposition);
  const visibleWagons=baseWagons.filter(item=>isLnp||myWagonNumbers.has(item.wagon_number));
  const orderedWagons=[...visibleWagons].sort((a,b)=>a.wagon_number-b.wagon_number);
  const totalOccupied=seats.filter(item=>visibleWagons.some(w=>w.id===item.wagon_id)&&item.occupied).length;
  const totalSeats=visibleWagons.length*43;
  const compositionForDay=compositions.find(item=>item.practice_day_id===selectedPracticeDayId);
  useEffect(()=>{
    if(!isLnp||!selectedPracticeDayId)return;
    const selected=practiceDays.find(day=>day.id===selectedPracticeDayId);
    if(selected&&selected.practice_date<today){
      const next=practiceDays.find(day=>day.practice_date>=today);
      setSelectedPracticeDayId(next?.id||'');
    }
  },[clockDate,isLnp,selectedPracticeDayId,practiceDays]);
  const assignmentsForWagon=(wagonNo:number)=>dayAssignments.filter(item=>item.wagon_no===wagonNo);
  const assignmentsVersion=dayAssignments.map(item=>item.id+':'+item.wagon_no+':'+item.conductor_id).sort().join('|');
  const canEditWagon=(wagon:Wagon)=>wagon.condition_status==='эксплуатируется'&&(isLnp||dayAssignments.some(item=>item.wagon_no===wagon.wagon_number&&item.conductor_id===conductorId));

  useEffect(()=>{
    const targetDayId=isLnp?selectedPracticeDayId:(currentDay?.id||'');
    if(!targetDayId){setSelectedComposition('');return;}
    const match=compositions.find(item=>item.practice_day_id===targetDayId);
    if(match){setSelectedComposition(match.id);if(isLnp)setCompositionTitle(match.title);}
    else setSelectedComposition('');
  },[selectedPracticeDayId,isLnp,compositions,currentDay?.id]);

  const reverseTrain=async()=>{
    if(!selectedTrain||!isLnp)return;
    const direction=trainReversed?'forward':'reverse';
    const {error:e}=await supabase.from('train_compositions').update({direction}).eq('id',selectedTrain.id);
    if(e){setError('Не удалось повернуть состав: '+e.message);return;}
    setCompositions(previous=>previous.map(item=>item.id===selectedTrain.id?{...item,direction}:item));
  };

  const createComposition=async()=>{
    if(!selectedPracticeDayId){setError('Сначала выбери дату из журнала практики.');return;}
    setSaving(true);setError('');setNotice('');
    const {data,error:e}=await supabase.from('train_compositions')
      .insert({title:compositionTitle.trim()||'Состав поезда',created_by:currentUserId,practice_day_id:selectedPracticeDayId})
      .select('id,title,created_at,direction,practice_day_id').single();
    if(e)setError('Не удалось создать состав: '+e.message);
    else if(data){setCompositions(previous=>[...previous.filter(x=>x.id!==data.id),data as Composition]);setSelectedComposition(data.id);setNotice('Состав для '+formatPracticeDate(selectedDay?.practice_date||today)+' создан');}
    setSaving(false);
  };

  const ensureSeats=async(wagonId:string)=>{
    const rows=ALL_SEATS.map(seat_no=>({wagon_id:wagonId,seat_no,occupied:false}));
    const {error:e}=await supabase.from('train_seats').upsert(rows,{onConflict:'wagon_id,seat_no',ignoreDuplicates:true});
    if(e)throw e;
  };

  const addWagon=async()=>{
    if(!selectedComposition||!wagonNumber.trim())return;
    const number=Number(wagonNumber);
    if(!Number.isInteger(number)||number<1){setError('Укажи корректный номер вагона.');return;}
    if(wagons.some(item=>item.composition_id===selectedComposition&&item.wagon_number===number)){setError('В этом составе уже есть вагон с таким номером.');return;}
    setSaving(true);setError('');setNotice('');
    const {data,error:e}=await supabase.from('train_wagons').insert({
      composition_id:selectedComposition,wagon_number:number,inventory_number:wagonInventory.trim()||null,
      condition_status:wagonCondition,sort_order:wagons.filter(item=>item.composition_id===selectedComposition).length
    }).select('id,composition_id,wagon_number,orientation,conductor_id,sort_order,inventory_number,condition_status').single();
    if(e||!data){setError('Не удалось добавить вагон: '+(e?.message||'нет ответа базы'));setSaving(false);return;}
    try{
      await ensureSeats(data.id);
      setWagons(previous=>[...previous.filter(x=>x.id!==data.id),data as Wagon]);
      setSeats(previous=>[...previous.filter(x=>x.wagon_id!==data.id),...ALL_SEATS.map(seat_no=>({wagon_id:data.id,seat_no,occupied:false,updated_at:new Date().toISOString()}))]);
      setWagonNumber('');setWagonInventory('');setWagonCondition('эксплуатируется');
      setNotice('Вагон добавлен: 43 места готовы');
    }catch(e2){
      await supabase.from('train_wagons').delete().eq('id',data.id);
      setError('Не удалось подготовить места вагона: '+(e2 as Error).message);
    }
    setSaving(false);
  };

  const syncWagonsWithPractice=async()=>{
    if(!selectedComposition||!selectedPracticeDayId)return;
    const required=Array.from(new Set(dayAssignments.map(item=>item.wagon_no))).filter(n=>n>0).sort((a,b)=>a-b);
    const missing=required.filter(number=>!wagons.some(w=>w.composition_id===selectedComposition&&w.wagon_number===number));
    if(!missing.length){setNotice('Все вагоны из назначений уже есть в составе');return;}
    setSyncing(true);setError('');setNotice('');
    try{
      for(const number of missing){
        const {data,error:e}=await supabase.from('train_wagons').upsert({
          composition_id:selectedComposition,wagon_number:number,sort_order:wagons.filter(w=>w.composition_id===selectedComposition).length+missing.indexOf(number)
        },{onConflict:'composition_id,wagon_number',ignoreDuplicates:true})
          .select('id,composition_id,wagon_number,orientation,conductor_id,sort_order,inventory_number,condition_status').maybeSingle();
        if(e)throw e;
        let row=data as Wagon|null;
        if(!row){
          const {data:existing,error:fetchError}=await supabase.from('train_wagons').select('id,composition_id,wagon_number,orientation,conductor_id,sort_order,inventory_number,condition_status').eq('composition_id',selectedComposition).eq('wagon_number',number).single();
          if(fetchError)throw fetchError;
          row=existing as Wagon;
        }
        await ensureSeats(row.id);
        setWagons(previous=>[...previous.filter(w=>w.id!==row!.id),row!]);
        setSeats(previous=>[...previous.filter(s=>s.wagon_id!==row!.id),...ALL_SEATS.map(seat_no=>({wagon_id:row!.id,seat_no,occupied:false,updated_at:new Date().toISOString()}))]);
      }
      setNotice('Состав синхронизирован с назначениями практики');
    }catch(e){setError('Не удалось синхронизировать вагоны: '+(e as Error).message);}
    finally{setSyncing(false);}
  };

  useEffect(()=>{
    if(!isLnp||!selectedTrain||!selectedPracticeDayId||syncing)return;
    const required=Array.from(new Set(dayAssignments.map(item=>item.wagon_no))).filter(n=>n>0);
    const missing=required.some(number=>!wagons.some(w=>w.composition_id===selectedComposition&&w.wagon_number===number));
    if(missing)void syncWagonsWithPractice();
  },[isLnp,selectedTrain?.id,selectedPracticeDayId,selectedComposition,assignmentsVersion,wagons.length,syncing]);

  const toggleSeat=async(wagon:Wagon,seatNo:number)=>{
    if(!canEditWagon(wagon))return;
    const old=seats.find(item=>item.wagon_id===wagon.id&&item.seat_no===seatNo);
    if(!old){setError('Место не найдено в базе. Нажми «Синхронизировать вагоны с практикой».');return;}
    const next=!old.occupied;
    const updatedAt=new Date().toISOString();
    setError('');
    setSeats(previous=>previous.map(item=>item.wagon_id===wagon.id&&item.seat_no===seatNo?{...item,occupied:next,updated_at:updatedAt}:item));
    const {data,error:e}=await supabase.from('train_seats').update({occupied:next,updated_by:currentUserId,updated_at:updatedAt})
      .eq('wagon_id',wagon.id).eq('seat_no',seatNo).select('wagon_id,seat_no,occupied,updated_at').single();
    if(e||!data){
      setSeats(previous=>previous.map(item=>item.wagon_id===wagon.id&&item.seat_no===seatNo?old:item));
      setError('Не удалось сохранить место '+seatNo+': '+(e?.message||'нет подтверждения базы'));
    }else{
      setSeats(previous=>[...previous.filter(item=>!(item.wagon_id===wagon.id&&item.seat_no===seatNo)),data as Seat]);
    }
  };

  const updateWagon=async(wagon:Wagon,patch:Partial<Wagon>)=>{
    const {data,error:e}=await supabase.from('train_wagons').update(patch).eq('id',wagon.id)
      .select('id,composition_id,wagon_number,orientation,conductor_id,sort_order,inventory_number,condition_status').single();
    if(e||!data){setError('Не удалось изменить вагон: '+(e?.message||'нет ответа базы'));return;}
    setWagons(previous=>[...previous.filter(item=>item.id!==wagon.id),data as Wagon]);
  };

  const moveWagon=async(wagon:Wagon,direction:-1|1)=>{
    const list=[...wagons.filter(item=>item.composition_id===wagon.composition_id)].sort((a,b)=>a.sort_order-b.sort_order);
    const index=list.findIndex(item=>item.id===wagon.id);const target=list[index+direction];if(!target)return;
    const first=await supabase.from('train_wagons').update({sort_order:target.sort_order}).eq('id',wagon.id);
    const second=await supabase.from('train_wagons').update({sort_order:wagon.sort_order}).eq('id',target.id);
    if(first.error||second.error){setError('Не удалось переставить вагоны: '+(first.error||second.error)?.message);return;}
    await load();
  };

  const deleteWagon=async(wagon:Wagon)=>{
    if(!window.confirm('Удалить вагон № '+wagon.wagon_number+' и все отметки мест?'))return;
    const {error:e}=await supabase.from('train_wagons').delete().eq('id',wagon.id);
    if(e){setError('Не удалось удалить вагон: '+e.message);return;}
    setWagons(previous=>previous.filter(item=>item.id!==wagon.id));
    setSeats(previous=>previous.filter(item=>item.wagon_id!==wagon.id));
  };

  const copyLink=(wagon:Wagon)=>{
    const url=window.location.origin+window.location.pathname+'?wagon='+encodeURIComponent(wagon.id);
    void navigator.clipboard.writeText(url);
  };

  if(loading)return <div className="panel"><div className="empty">Загружаем схему состава…</div></div>;

  if(standaloneWagonId){
    const wagon=wagons.find(item=>item.id===standaloneWagonId);
    const linkedComposition=wagons.find(item=>item.id===standaloneWagonId)?.composition_id;
    const wagonPracticeDay=compositions.find(item=>item.id===linkedComposition)?.practice_day_id;
    const allowed=isLnp||!!wagon&&dayAssignments.some(item=>item.wagon_no===wagon.wagon_number&&item.conductor_id===conductorId);
    const isActivePractice=!!activeDayId&&wagonPracticeDay===activeDayId;
    if(!wagon||!allowed||!isActivePractice)return <div className="panel"><h3>Схема вагона пока недоступна</h3><p className="muted">Ссылка действует только в дату практики, к которой привязан вагон. После окончания даты схема закрывается автоматически.</p></div>;
    return <div className="train-page">
      <div className="section-heading"><div><span className="pill">ЛИЧНАЯ СХЕМА ВАГОНА</span><h2>Вагон № {wagon.wagon_number}</h2><p className="muted">{formatPracticeDate(currentDay?.practice_date||selectedDay?.practice_date||today)} · {conductors.find(item=>item.id===conductorId)?.name||'Просмотр ЛНП'}</p></div><a className="secondary" href={window.location.pathname}>К журналу</a></div>
      <WagonDiagram wagon={wagon} seats={seats.filter(item=>item.wagon_id===wagon.id)} canEdit={canEditWagon(wagon)} canRotate={isLnp} onToggle={seat=>void toggleSeat(wagon,seat)} onReverse={()=>void updateWagon(wagon,{orientation:wagon.orientation==='6-1'?'1-6':'6-1'})}/>
      {error&&<div className="alert error">{error}</div>}
    </div>;
  }

  return <div className="train-page">
    <div className="section-heading"><div><span className="pill">РАССАДКА И ЗАНЯТЫЕ МЕСТА</span><h2>Состав поезда</h2><p className="muted">Схема привязана к дате практики. Белые места свободны, красные заняты. Проводники отмечают места только в назначенных им вагонах.</p></div><TrainFront size={36}/></div>
    {isLnp&&<section className="panel train-tools">
      <div className="form-grid">
        <label>Дата практики<select value={selectedPracticeDayId} onChange={event=>setSelectedPracticeDayId(event.target.value)}>
          <option value="">Выбери дату практики</option>{practiceDays.map(day=><option key={day.id} value={day.id}>{formatPracticeDate(day.practice_date)}</option>)}
        </select></label>
        <label>Название состава<input value={compositionTitle} onChange={event=>setCompositionTitle(event.target.value)} placeholder="Например, Новогодний Экспресс"/></label>
        <button type="button" className="primary" disabled={saving||!selectedPracticeDayId||!!compositionForDay} onClick={()=>void createComposition()}><Plus size={15}/>{compositionForDay?'Состав на эту дату создан':'Создать состав на дату'}</button>
      </div>
      {selectedPracticeDayId&&<div className="train-add-row">
        <label>Номер вагона<input type="number" min="1" step="1" value={wagonNumber} onChange={event=>setWagonNumber(event.target.value)} placeholder="Например, 3"/></label>
        <label>Инвентарный номер<input value={wagonInventory} onChange={event=>setWagonInventory(event.target.value)} placeholder="Например, 051-003"/></label>
        <label>Состояние вагона<select value={wagonCondition} onChange={event=>setWagonCondition(event.target.value as Wagon['condition_status'])}>{conditionOptions.map(value=><option key={value}>{value}</option>)}</select></label>
        <button type="button" className="primary" disabled={saving||!wagonNumber.trim()||!selectedComposition} onClick={()=>void addWagon()}><Plus size={15}/> Добавить вагон</button>
      </div>}
      {selectedTrain&&<div className="train-tools-actions">
        <button type="button" className="secondary" disabled={syncing} onClick={()=>void syncWagonsWithPractice()}><RefreshCw size={14}/> {syncing?'Синхронизируем…':'Синхронизировать вагоны с практикой'}</button>
        <span className="muted">Назначения и проводники берутся из журнала практики автоматически</span>
      </div>}
    </section>}
    {error&&<div className="alert error">{error}</div>}{notice&&<div className="alert success">{notice}</div>}
    {!activeDayId&&<div className="panel"><h3>Сегодня практики нет</h3><p className="muted">Схема состава появится в дату, на которую в журнале назначены проводники. ЛНП может выбрать будущую дату для подготовки.</p></div>}
    {isLnp&&selectedDay&&<div className="train-date-banner"><CalendarDaysIcon/>Практика: <b>{formatPracticeDate(selectedDay.practice_date)}</b>{selectedDay.practice_date===today?' · Сегодня':' · Предварительный просмотр'}</div>}
    {activeDayId&&isLnp&&!selectedTrain&&<div className="panel"><h3>Состав на эту дату ещё не создан</h3><p className="muted">Создай состав, затем синхронизируй его с назначениями — недостающие вагоны появятся автоматически.</p></div>}
    {activeDayId&&!isLnp&&!visibleWagons.length&&<div className="panel"><h3>Сегодня ты не назначен в вагон</h3><p className="muted">Личная схема появится автоматически в день твоей практики, если ЛНП назначил тебя в вагон.</p></div>}
    {visibleWagons.length>0&&<div className="train-total-strip"><span>В составе <b>{visibleWagons.length}</b> ваг.</span><span><b>{totalOccupied}</b> занято</span><span><b>{totalSeats-totalOccupied}</b> свободно</span><span className="train-live-dot">Онлайн</span></div>}
    {isLnp&&selectedTrain&&<section className="train-direction-panel"><div><span className="train-wagon-kicker">НАПРАВЛЕНИЕ СОСТАВА</span><b>{trainReversed?'Обратное направление':'Основное направление'}</b><small>Отражает весь состав в обратную сторону</small></div><button type="button" className="primary" onClick={()=>void reverseTrain()}><RotateCcw size={16}/>{trainReversed?'Вернуть состав':'Повернуть весь состав'}</button></section>}
    <div className="train-line train-line-vertical" aria-label="Состав поезда">
      {orderedWagons.map((wagon,index)=>{
        const assigned=assignmentsForWagon(wagon.wagon_number);
        return <div className="train-line-item" key={wagon.id}>
          {isLnp&&<div className="train-wagon-admin-row">
            <div className="train-wagon-order"><button type="button" className="secondary icon-btn" disabled={index===0} title="Переместить выше" onClick={()=>void moveWagon(wagon,-1)}><ArrowUp size={14}/></button><button type="button" className="secondary icon-btn" disabled={index===orderedWagons.length-1} title="Переместить ниже" onClick={()=>void moveWagon(wagon,1)}><ArrowDown size={14}/></button><button type="button" className="danger icon-btn" title="Удалить вагон" onClick={()=>void deleteWagon(wagon)}><Trash2 size={14}/></button></div>
            <label className="train-inline-field">Состояние<select value={wagon.condition_status||'эксплуатируется'} onChange={event=>void updateWagon(wagon,{condition_status:event.target.value as Wagon['condition_status']})}>{conditionOptions.map(value=><option key={value}>{value}</option>)}</select></label>
            <button type="button" className="secondary icon-btn" title="Ссылка на вагон" onClick={()=>copyLink(wagon)}><Link2 size={14}/></button>
          </div>}
          <div className="train-assigned-conductors"><Users size={14}/><span>{assigned.length?assigned.sort((a,b)=>a.slot-b.slot).map(item=>conductors.find(person=>person.id===item.conductor_id)?.name||'Проводник').join(' · '):'На эту дату проводники не назначены'}</span><small>{wagon.wagon_number===3?'Штабной · бумажные билеты':wagon.wagon_number<=3?'Бумажные билеты':wagon.wagon_number<=6?'Электронные билеты':'Дополнительный'}</small></div>
          <WagonDiagram wagon={wagon} seats={seats.filter(item=>item.wagon_id===wagon.id)} canEdit={canEditWagon(wagon)} canRotate={isLnp} onToggle={seat=>void toggleSeat(wagon,seat)} onReverse={()=>void updateWagon(wagon,{orientation:wagon.orientation==='6-1'?'1-6':'6-1'})} trainReversed={trainReversed}/>
        </div>;
      })}
    </div>
    {orderedWagons.length>0&&<section className="panel train-inventory-panel">
      <div className="train-inventory-heading"><div><span className="train-wagon-kicker">ПОСЛЕ СПИСКА ВАГОНОВ</span><h3>Инвентарные номера</h3></div><span>{orderedWagons.length} ваг.</span></div>
      <div className="train-inventory-list">
        {orderedWagons.map(wagon=><div className="train-inventory-row" key={wagon.id}>
          <b>Вагон № {wagon.wagon_number}</b>
          {isLnp?<input aria-label={'Инвентарный номер вагона '+wagon.wagon_number} defaultValue={wagon.inventory_number||''} key={wagon.id+'-'+(wagon.inventory_number||'')} placeholder="Инвентарный номер не указан" onBlur={event=>{const value=event.target.value.trim()||null;if(value!==wagon.inventory_number)void updateWagon(wagon,{inventory_number:value});}}/>:<span>{wagon.inventory_number||'Не указан'}</span>}
        </div>)}
      </div>
    </section>}
  </div>;
}

function CalendarDaysIcon(){return <span className="train-calendar-icon">▦</span>;}

export function ConductorWagonLinks({conductors}:{conductors:Conductor[]}){
  const [items,setItems]=useState<Array<{wagon:Wagon;conductor:Conductor;date:string}>>([]);
  const [loading,setLoading]=useState(true);
  useEffect(()=>{
    let active=true;
    const loadLinks=async()=>{
      const today=todayLocal();
      const {data:days}=await supabase.from('practice_days').select('id,practice_date').gte('practice_date',today).order('practice_date',{ascending:true}).limit(1);
      const day=days?.[0];
      if(!day){if(active){setItems([]);setLoading(false);}return;}
      const [{data:assignments},{data:compositions}]=await Promise.all([
        supabase.from('practice_assignments').select('wagon_no,conductor_id').eq('practice_day_id',day.id),
        supabase.from('train_compositions').select('id,practice_day_id').eq('practice_day_id',day.id)
      ]);
      const compositionId=compositions?.[0]?.id;
      if(!compositionId){if(active){setItems([]);setLoading(false);}return;}
      const {data:wagons}=await supabase.from('train_wagons')
        .select('id,composition_id,wagon_number,orientation,conductor_id,sort_order,inventory_number,condition_status')
        .eq('composition_id',compositionId);
      const result=(assignments||[]).flatMap(a=>{
        const wagon=(wagons||[]).find((w:any)=>w.wagon_number===a.wagon_no) as Wagon|undefined;
        const conductor=conductors.find(p=>p.id===a.conductor_id);
        return wagon&&conductor?[{wagon,conductor,date:day.practice_date}]:[];
      });
      if(active){setItems(result);setLoading(false);}
    };
    void loadLinks();
    const channel=supabase.channel('train-links-next-practice')
      .on('postgres_changes',{event:'*',schema:'public',table:'practice_assignments'},()=>{void loadLinks();})
      .on('postgres_changes',{event:'*',schema:'public',table:'train_wagons'},()=>{void loadLinks();})
      .on('postgres_changes',{event:'*',schema:'public',table:'practice_days'},()=>{void loadLinks();})
      .subscribe();
    const timer=window.setInterval(()=>{void loadLinks();},30000);
    return()=>{active=false;window.clearInterval(timer);void supabase.removeChannel(channel);};
  },[conductors]);
  if(loading)return <section className="panel"><div className="empty">Загружаем ссылки на вагоны…</div></section>;
  if(!items.length)return <section className="panel train-links-panel"><h3>Ссылки на вагоны</h3><p className="muted">Ссылки появятся после создания состава на ближайшую дату практики.</p></section>;
  const future=items[0].date>todayLocal();
  return <section className="panel train-links-panel"><h3>Ссылки на вагоны · {formatPracticeDate(items[0].date)}</h3>
    {future&&<p className="muted">Можно отправить ссылки заранее. Проводникам схема откроется в день их практики.</p>}
    {items.map((item,index)=><div className="list-row" key={item.wagon.id+'-'+item.conductor.id+'-'+index}>
      <div className="grow"><b>Вагон № {item.wagon.wagon_number} · {item.conductor.name}</b><small>{item.wagon.inventory_number?'Инв. № '+item.wagon.inventory_number:'ПВ48-051'}</small></div>
      <a className="small-btn" href={'?wagon='+encodeURIComponent(item.wagon.id)} target="_blank" rel="noreferrer">Открыть вагон</a>
      <button type="button" className="secondary icon-btn" title="Скопировать ссылку" onClick={()=>void navigator.clipboard.writeText(window.location.origin+window.location.pathname+'?wagon='+encodeURIComponent(item.wagon.id))}><Link2 size={15}/></button>
    </div>)}
  </section>;
}
