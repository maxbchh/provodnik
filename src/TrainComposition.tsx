import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Plus, Trash2, Link2, RotateCcw, TrainFront, Users } from 'lucide-react';
import { supabase } from './supabase';

type Conductor = { id: string; name: string };
type Composition = { id: string; title: string; created_at: string };
type Wagon = { id: string; composition_id: string; wagon_number: number; orientation: '6-1' | '1-6'; conductor_id: string | null; sort_order: number };
type Seat = { wagon_id: string; seat_no: number; occupied: boolean; updated_at: string };
type Props = { currentUserId: string; isLnp: boolean; conductorId: string | null; conductors: Conductor[]; standaloneWagonId?: string | null };

const TOP_A = [1,4,6,8,10,12,14,16,18,20];
const TOP_B = [2,3,5,7,9,11,13,15,17,19];
const BOTTOM_A = [43,41,39,37,35,33,31,29,27,25,23];
const BOTTOM_B = [42,40,38,36,34,32,30,28,26,24,22,21];
const ALL_SEATS = Array.from({ length: 43 }, (_, index) => index + 1);

function SeatButton({ seat, onClick, occupied, canEdit }: { seat: number; onClick: () => void; occupied: boolean; canEdit: boolean }) {
  return <button type="button" className={'train-seat ' + (occupied ? 'is-occupied' : '')} aria-label={'Место ' + seat + (occupied ? ', занято' : ', свободно')} aria-pressed={occupied} disabled={!canEdit} onClick={onClick}>{seat}</button>;
}

function WagonDiagram({ wagon, seats, canEdit, onToggle, onReverse }: {
  wagon: Wagon; seats: Seat[]; canEdit: boolean; onToggle: (seat: number) => void; onReverse: () => void;
}) {
  const occupied = new Set(seats.filter(item => item.occupied).map(item => item.seat_no));
  const seat = (number: number) => <SeatButton key={number} seat={number} occupied={occupied.has(number)} canEdit={canEdit} onClick={() => onToggle(number)} />;
  return <section className="train-wagon-card">
    <div className="train-wagon-head">
      <div><span className="train-wagon-kicker">ВАГОН</span><strong>№ {wagon.wagon_number}</strong></div>
      <span className="train-wagon-count">{occupied.size}/43 занято</span>
      {canEdit && <button type="button" className="secondary train-reverse" onClick={onReverse}><RotateCcw size={14}/> {wagon.orientation === '6-1' ? '6 → 1' : '1 → 6'}</button>}
    </div>
    <div className={'train-wagon-layout ' + (wagon.orientation === '1-6' ? 'train-reversed' : '')}>
      <div className="train-conductor-zone"><b>ПРОВОДНИК</b><span>×</span></div>
      <div className="train-seat-deck train-upper-deck">
        <div className="train-seat-row">{TOP_A.map(seat)}</div>
        <div className="train-seat-row">{TOP_B.map(seat)}</div>
      </div>
      <div className="train-compartment-deck">
        {Array.from({ length: 6 }, (_, index) => <div className="train-compartment" key={index}>{index + 1}</div>)}
      </div>
      <div className="train-seat-deck train-lower-deck">
        <div className="train-seat-row">{BOTTOM_A.map(seat)}</div>
        <div className="train-seat-row">{BOTTOM_B.map(seat)}</div>
      </div>
    </div>
    <div className="train-wagon-legend"><span><i className="train-legend-free"/> Свободно</span><span><i className="train-legend-busy"/> Занято</span><small>{canEdit ? 'Нажми на место, чтобы изменить статус' : 'Отметки доступны только в своём вагоне'}</small></div>
  </section>;
}

export default function TrainComposition({ currentUserId, isLnp, conductorId, conductors, standaloneWagonId = null }: Props) {
  const [compositions, setCompositions] = useState<Composition[]>([]);
  const [selectedComposition, setSelectedComposition] = useState('');
  const [wagons, setWagons] = useState<Wagon[]>([]);
  const [seats, setSeats] = useState<Seat[]>([]);
  const [wagonNumber, setWagonNumber] = useState('');
  const [wagonConductor, setWagonConductor] = useState('');
  const [compositionTitle, setCompositionTitle] = useState('Состав поезда');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [compositionResult, wagonResult, seatResult] = await Promise.all([
        supabase.from('train_compositions').select('id,title,created_at').order('created_at', { ascending: true }),
        supabase.from('train_wagons').select('id,composition_id,wagon_number,orientation,conductor_id,sort_order').order('sort_order', { ascending: true }),
        supabase.from('train_seats').select('wagon_id,seat_no,occupied,updated_at')
      ]);
      if (compositionResult.error) throw compositionResult.error;
      if (wagonResult.error) throw wagonResult.error;
      if (seatResult.error) throw seatResult.error;
      const nextCompositions = (compositionResult.data || []) as Composition[];
      const nextWagons = (wagonResult.data || []) as Wagon[];
      setCompositions(nextCompositions);
      setWagons(nextWagons);
      setSeats((seatResult.data || []) as Seat[]);
      setSelectedComposition(previous => previous && nextCompositions.some(item => item.id === previous) ? previous : nextCompositions[0]?.id || '');
      if (nextCompositions[0]) setCompositionTitle(nextCompositions[0].title);
    } catch (e) {
      setError('Не удалось загрузить состав: ' + ((e as Error).message || 'ошибка'));
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const channel = supabase.channel('train-seat-map-' + (standaloneWagonId || selectedComposition || 'all'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'train_seats' }, payload => {
        const row = (payload.new || payload.old) as Seat;
        if (!row?.wagon_id) return;
        if (payload.eventType === 'DELETE') setSeats(previous => previous.filter(item => !(item.wagon_id === row.wagon_id && item.seat_no === row.seat_no)));
        else setSeats(previous => [...previous.filter(item => !(item.wagon_id === row.wagon_id && item.seat_no === row.seat_no)), row]);
      }).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [selectedComposition, standaloneWagonId]);

  const visibleWagons = useMemo(() => {
    const list = wagons.filter(item => standaloneWagonId ? item.id === standaloneWagonId : (!isLnp ? item.conductor_id === conductorId : item.composition_id === selectedComposition));
    return [...list].sort((a, b) => a.sort_order - b.sort_order);
  }, [wagons, standaloneWagonId, isLnp, conductorId, selectedComposition]);

  const createComposition = async () => {
    setSaving(true); setError('');
    const { data, error: saveError } = await supabase.from('train_compositions').insert({ title: compositionTitle.trim() || 'Состав поезда', created_by: currentUserId }).select('id,title,created_at').single();
    if (saveError) setError('Не удалось создать состав: ' + saveError.message);
    else if (data) { setCompositions(previous => [...previous, data as Composition]); setSelectedComposition(data.id); setNotice('Состав создан'); }
    setSaving(false);
  };

  const addWagon = async () => {
    if (!selectedComposition || !wagonNumber.trim()) return;
    const number = Number(wagonNumber);
    if (!Number.isInteger(number) || number < 1) { setError('Укажи корректный номер вагона.'); return; }
    if (wagons.some(item => item.composition_id === selectedComposition && item.wagon_number === number)) { setError('В этом составе уже есть вагон с таким номером.'); return; }
    setSaving(true); setError(''); setNotice('');
    const { data, error: insertError } = await supabase.from('train_wagons').insert({
      composition_id: selectedComposition, wagon_number: number, conductor_id: wagonConductor || null,
      sort_order: wagons.filter(item => item.composition_id === selectedComposition).length
    }).select('id,composition_id,wagon_number,orientation,conductor_id,sort_order').single();
    if (insertError || !data) { setError('Не удалось добавить вагон: ' + (insertError?.message || 'нет ответа базы')); setSaving(false); return; }
    const { error: seatError } = await supabase.from('train_seats').insert(ALL_SEATS.map(seat_no => ({ wagon_id: data.id, seat_no })));
    if (seatError) {
      await supabase.from('train_wagons').delete().eq('id', data.id);
      setError('Вагон не добавлен: не удалось создать места. ' + seatError.message);
    } else {
      setWagons(previous => [...previous, data as Wagon]); setSeats(previous => [...previous, ...ALL_SEATS.map(seat_no => ({ wagon_id: data.id, seat_no, occupied: false, updated_at: new Date().toISOString() }))]);
      setWagonNumber(''); setWagonConductor(''); setNotice('Вагон добавлен: все 43 места свободны');
    }
    setSaving(false);
  };

  const toggleSeat = async (wagon: Wagon, seatNo: number) => {
    if (saving || (!isLnp && wagon.conductor_id !== conductorId)) return;
    const old = seats.find(item => item.wagon_id === wagon.id && item.seat_no === seatNo);
    if (!old) { setError('Место ещё не создано в базе. Обнови состав или попроси ЛНП пересоздать вагон.'); return; }
    setSaving(true); setError(''); setNotice('');
    const next = !old.occupied;
    const { data, error: saveError } = await supabase.from('train_seats')
      .update({ occupied: next, updated_by: currentUserId, updated_at: new Date().toISOString() })
      .eq('wagon_id', wagon.id).eq('seat_no', seatNo)
      .select('wagon_id,seat_no,occupied,updated_at').single();
    if (saveError || !data) setError('Не удалось сохранить место ' + seatNo + ': ' + (saveError?.message || 'нет подтверждения базы'));
    else { setSeats(previous => [...previous.filter(item => !(item.wagon_id === wagon.id && item.seat_no === seatNo)), data as Seat]); setNotice('Место ' + seatNo + (next ? ' отмечено занятым' : ' освобождено')); }
    setSaving(false);
  };

  const updateWagon = async (wagon: Wagon, patch: Partial<Wagon>) => {
    const { data, error: saveError } = await supabase.from('train_wagons').update(patch).eq('id', wagon.id)
      .select('id,composition_id,wagon_number,orientation,conductor_id,sort_order').single();
    if (saveError || !data) { setError('Не удалось изменить вагон: ' + (saveError?.message || 'нет ответа базы')); return; }
    setWagons(previous => previous.map(item => item.id === wagon.id ? data as Wagon : item));
  };

  const moveWagon = async (wagon: Wagon, direction: -1 | 1) => {
    const list = [...wagons.filter(item => item.composition_id === wagon.composition_id)].sort((a,b) => a.sort_order-b.sort_order);
    const index = list.findIndex(item => item.id === wagon.id); const target = list[index + direction];
    if (!target) return;
    const first = await supabase.from('train_wagons').update({ sort_order: target.sort_order }).eq('id', wagon.id);
    const second = await supabase.from('train_wagons').update({ sort_order: wagon.sort_order }).eq('id', target.id);
    if (first.error || second.error) { setError('Не удалось переставить вагоны: ' + (first.error || second.error)?.message); return; }
    await load();
  };

  const deleteWagon = async (wagon: Wagon) => {
    if (!window.confirm('Удалить вагон № ' + wagon.wagon_number + ' и все отметки мест?')) return;
    const { error: deleteError } = await supabase.from('train_wagons').delete().eq('id', wagon.id);
    if (deleteError) { setError('Не удалось удалить вагон: ' + deleteError.message); return; }
    setWagons(previous => previous.filter(item => item.id !== wagon.id));
    setSeats(previous => previous.filter(item => item.wagon_id !== wagon.id));
  };

  const copyLink = (wagon: Wagon) => {
    const url = window.location.origin + window.location.pathname + '?wagon=' + encodeURIComponent(wagon.id);
    void navigator.clipboard.writeText(url);
    setNotice('Ссылка на вагон № ' + wagon.wagon_number + ' скопирована');
  };

  if (loading) return <div className="panel"><div className="empty">Загружаем схему состава…</div></div>;

  if (standaloneWagonId) {
    const wagon = visibleWagons[0];
    if (!wagon) return <div className="panel"><h3>Вагон недоступен</h3><p className="muted">У этой ссылки нет доступа к вагону. Войди под своим аккаунтом проводника или ЛНП и открой личную ссылку.</p></div>;
    return <div className="train-page">
      <div className="section-heading"><div><span className="pill">ЛИЧНАЯ СХЕМА ВАГОНА</span><h2>Вагон № {wagon.wagon_number}</h2><p className="muted">{conductors.find(item => item.id === wagon.conductor_id)?.name || 'Проводник не назначен'} · {visibleWagons.filter(item => item.conductor_id === conductorId).length ? 'Твой вагон' : 'Просмотр ЛНП'}</p></div><a className="secondary" href={window.location.pathname}>К журналу</a></div>
      <WagonDiagram wagon={wagon} seats={seats.filter(item => item.wagon_id === wagon.id)} canEdit={isLnp || wagon.conductor_id === conductorId} onToggle={seat => void toggleSeat(wagon, seat)} onReverse={() => void updateWagon(wagon, { orientation: wagon.orientation === '6-1' ? '1-6' : '6-1' })}/>
      {error && <div className="alert error">{error}</div>}{notice && <div className="alert success">{notice}</div>}
    </div>;
  }

  return <div className="train-page">
    <div className="section-heading"><div><span className="pill">РАССАДКА И ЗАНЯТЫЕ МЕСТА</span><h2>Состав поезда</h2><p className="muted">Собери вагоны в нужном порядке. Белые места свободны, красные заняты. Проводник меняет места только в назначенном ему вагоне.</p></div><TrainFront size={36}/></div>
    {isLnp && <section className="panel train-tools">
      <div className="form-grid"><label>Название состава<input value={compositionTitle} onChange={event => setCompositionTitle(event.target.value)} placeholder="Например, Поезд № 1"/></label>
        <label>Текущий состав<select value={selectedComposition} onChange={event => setSelectedComposition(event.target.value)}><option value="">Не выбран</option>{compositions.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
        <button type="button" className="primary" disabled={saving} onClick={() => void createComposition()}><Plus size={15}/> {compositions.length ? 'Создать ещё один состав' : 'Создать состав'}</button>
      </div>
      {compositions.length > 0 && <div className="train-add-row"><label>Номер вагона<input type="number" min="1" step="1" value={wagonNumber} onChange={event => setWagonNumber(event.target.value)} placeholder="Например, 3"/></label>
        <label>Назначить проводника<select value={wagonConductor} onChange={event => setWagonConductor(event.target.value)}><option value="">Пока не назначен</option>{conductors.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
        <button type="button" className="primary" disabled={saving || !wagonNumber.trim()} onClick={() => void addWagon()}><Plus size={15}/> Добавить вагон</button>
      </div>}
      {compositions.length > 0 && <div className="train-share-list"><b>Персональные ссылки на вагоны</b>{wagons.filter(item => item.composition_id === selectedComposition).map(wagon => <div key={wagon.id}><span>Вагон № {wagon.wagon_number} · {conductors.find(person => person.id === wagon.conductor_id)?.name || 'не назначен'}</span><button type="button" className="secondary" onClick={() => copyLink(wagon)}><Link2 size={14}/> Скопировать ссылку</button><button type="button" className="secondary" onClick={() => window.open('?wagon=' + encodeURIComponent(wagon.id), '_blank', 'noopener,noreferrer')}>Открыть</button></div>)}</div>}
    </section>}
    {error && <div className="alert error">{error}</div>}{notice && <div className="alert success">{notice}</div>}
    {!isLnp && !visibleWagons.length && <div className="panel"><h3>Вагон ещё не назначен</h3><p className="muted">Попроси ЛНП назначить тебя на вагон — после этого здесь появится схема с местами.</p></div>}
    <div className="train-line" aria-label="Состав поезда">
      {visibleWagons.map((wagon, index) => <div className="train-line-item" key={wagon.id}>
        {isLnp && <div className="train-wagon-controls"><button type="button" className="secondary icon-btn" disabled={index===0} title="Переместить раньше" onClick={() => void moveWagon(wagon,-1)}><ArrowLeft size={14}/></button><button type="button" className="secondary icon-btn" disabled={index===visibleWagons.length-1} title="Переместить позже" onClick={() => void moveWagon(wagon,1)}><ArrowRight size={14}/></button><button type="button" className="danger icon-btn" title="Удалить вагон" onClick={() => void deleteWagon(wagon)}><Trash2 size={14}/></button></div>}
        {isLnp && <div className="train-assign-row"><label>Проводник<select value={wagon.conductor_id || ''} onChange={event => void updateWagon(wagon,{conductor_id:event.target.value||null})}><option value="">Не назначен</option>{conductors.map(person=><option key={person.id} value={person.id}>{person.name}</option>)}</select></label><button type="button" className="secondary icon-btn" title="Ссылка на вагон" onClick={() => copyLink(wagon)}><Link2 size={14}/></button></div>}
        <WagonDiagram wagon={wagon} seats={seats.filter(item => item.wagon_id === wagon.id)} canEdit={isLnp || wagon.conductor_id === conductorId} onToggle={seat => void toggleSeat(wagon,seat)} onReverse={() => void updateWagon(wagon,{orientation:wagon.orientation==='6-1'?'1-6':'6-1'})}/>
      </div>)}
      {isLnp && !visibleWagons.length && compositions.length > 0 && <div className="panel empty">Добавь первый вагон, чтобы начать собирать состав.</div>}
    </div>
  </div>;
}

export function ConductorWagonLinks({ conductors }: { conductors: Conductor[] }) {
  const [wagons, setWagons] = useState<Wagon[]>([]);
  useEffect(() => {
    let active = true;
    void supabase.from('train_wagons').select('id,composition_id,wagon_number,orientation,conductor_id,sort_order').order('sort_order').then(({data}) => {
      if (active) setWagons((data || []) as Wagon[]);
    });
    return () => { active = false; };
  }, []);
  const assigned = wagons.filter(item => item.conductor_id);
  if (!assigned.length) return null;
  return <section className="panel train-links-panel"><h3>Ссылки на вагоны</h3><p className="muted">Открой личную схему вагона или скопируй ссылку для проводника.</p>
    {assigned.map(wagon => <div className="list-row" key={wagon.id}><div className="grow"><b>Вагон № {wagon.wagon_number}</b><small>{conductors.find(person => person.id === wagon.conductor_id)?.name || 'Проводник'}</small></div><a className="small-btn" href={'?wagon=' + encodeURIComponent(wagon.id)} target="_blank" rel="noreferrer">Открыть вагон</a><button type="button" className="secondary icon-btn" title="Скопировать ссылку" onClick={() => void navigator.clipboard.writeText(window.location.origin + window.location.pathname + '?wagon=' + encodeURIComponent(wagon.id))}><Link2 size={15}/></button></div>)}
  </section>;
}
