import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { supabase } from './supabaseClient';

function isDarkSquare(r, c) {
  return (r + c) % 2 === 1; // Dark squares on 10x10 board
}

// Generate dark square positions for the top 4 rows (rows 0-3) = 20 squares
const TOP_20_DARK_SQUARES = [];
for (let r = 0; r < 4; r++) {
  for (let c = 0; c < 10; c++) {
    if (isDarkSquare(r, c)) TOP_20_DARK_SQUARES.push({ r, c });
  }
}

// Generate dark square positions for the bottom 4 rows (rows 6-9) = 20 squares
const BOTTOM_20_DARK_SQUARES = [];
for (let r = 6; r < 10; r++) {
  for (let c = 0; c < 10; c++) {
    if (isDarkSquare(r, c)) BOTTOM_20_DARK_SQUARES.push({ r, c });
  }
}

export default function Lobby() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [room, setRoom] = useState(null);
  const [players, setPlayers] = useState([]);
  const [currentPlayerId, setCurrentPlayerId] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const playerId = localStorage.getItem('playerId');
    setCurrentPlayerId(playerId);
  }, []);

  useEffect(() => {
    const fetchRoomAndPlayers = async () => {
      const { data: roomData, error: roomError } = await supabase
        .from('rooms')
        .select('*')
        .eq('room_code', code)
        .maybeSingle();

      if (roomError || !roomData) {
        setError('Room not found');
        return;
      }
      setRoom(roomData);

      const { data: playersData, error: playersError } = await supabase
        .from('players')
        .select('*')
        .eq('room_id', roomData.id)
        .order('draft_order', { ascending: true, nullsFirst: false });

      if (playersError) {
        setError(playersError.message);
        return;
      }
      setPlayers(playersData || []);
    };

    fetchRoomAndPlayers();

    const playersSubscription = supabase
      .channel('players-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'players', filter: `room_id=eq.${room?.id}` },
        () => {
          fetchRoomAndPlayers();
        }
      )
      .subscribe();

    const roomsSubscription = supabase
      .channel('rooms-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${room?.id}` },
        (payload) => {
          if (payload.new && (payload.new.status === 'drafting' || payload.new.status === 'playing')) {
            navigate(`/draft/${code}`);
          } else {
            fetchRoomAndPlayers();
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(playersSubscription);
      supabase.removeChannel(roomsSubscription);
    };
  }, [code, navigate, room?.id]);

  const toggleReady = async () => {
    if (!currentPlayerId) return;
    const player = players.find((p) => p.id === currentPlayerId);
    if (!player) return;

    const { error } = await supabase
      .from('players')
      .update({ is_ready: !player.is_ready })
      .eq('id', currentPlayerId);

    if (error) setError(error.message);
  };

  const startGame = async () => {
    if (!room) return;
    setLoading(true);
    setError('');

    try {
      const shuffled = [...players].sort(() => Math.random() - 0.5);
      for (let i = 0; i < shuffled.length; i++) {
        await supabase
          .from('players')
          .update({ draft_order: i })
          .eq('id', shuffled[i].id);
      }

      const p1 = shuffled[0];
      const p2 = shuffled[1] || shuffled[0];

      await supabase.from('items').delete().eq('room_id', room.id);

      const newPieces = [];

      // Player 1 (Red) pieces on bottom 4 rows (rows 6-9)
      BOTTOM_20_DARK_SQUARES.forEach((pos, idx) => {
        newPieces.push({
          room_id: room.id,
          name: `Red Checker ${idx + 1}`,
          category: 'Checkers',
          piece_type: 'man',
          board_row: pos.r,
          board_col: pos.c,
          drafted_by: p1.id,
          is_drafted: true,
          is_captured: false,
        });
      });

      // Player 2 (Blue) pieces on top 4 rows (rows 0-3)
      TOP_20_DARK_SQUARES.forEach((pos, idx) => {
        newPieces.push({
          room_id: room.id,
          name: `Blue Checker ${idx + 1}`,
          category: 'Checkers',
          piece_type: 'man',
          board_row: pos.r,
          board_col: pos.c,
          drafted_by: p2.id,
          is_drafted: true,
          is_captured: false,
        });
      });

      await supabase.from('items').insert(newPieces);

      await supabase
        .from('rooms')
        .update({ status: 'drafting', current_turn_index: 0 })
        .eq('id', room.id);

      navigate(`/draft/${code}`);
    } catch (err) {
      setError(err.message || 'Failed to start game');
      setLoading(false);
    }
  };

  const isHost = players.some((p) => p.id === currentPlayerId && p.is_host);

  if (error) return <div style={{ padding: '2rem', color: 'red' }}>Error: {error}</div>;
  if (!room) return <div style={{ padding: '2rem', textAlign: 'center' }}>Loading room...</div>;

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#0f172a', color: '#ffffff', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', fontFamily: 'sans-serif', padding: '1rem' }}>
      <div style={{ backgroundColor: '#1e293b', padding: '2.5rem', borderRadius: '16px', border: '1px solid #334155', width: '100%', maxWidth: '480px', boxShadow: '0 10px 30px rgba(0,0,0,0.5)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', borderBottom: '1px solid #334155', paddingBottom: '1rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.8rem', color: '#fef08a' }}>Room: {code}</h2>
          <span style={{ backgroundColor: '#334155', color: '#4ade80', padding: '4px 10px', borderRadius: '20px', fontSize: '0.85rem', fontWeight: 'bold' }}>
            {room.status.toUpperCase()}
          </span>
        </div>

        <h3 style={{ margin: '0 0 1rem 0', color: '#cbd5e1' }}>Players Lobby ({players.length}/2)</h3>
        <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 2rem 0' }}>
          {players.map((player) => (
            <li key={player.id} style={{ padding: '12px 16px', borderRadius: '10px', marginBottom: '10px', backgroundColor: '#0f172a', border: '1px solid #334155', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <strong style={{ fontSize: '1.05rem', color: '#f8fafc' }}>{player.display_name}</strong>
                {player.is_host && <span style={{ color: '#f59e0b', fontSize: '0.8rem', marginLeft: '6px' }}>(Host)</span>}
                {player.id === currentPlayerId && <span style={{ color: '#3b82f6', fontSize: '0.8rem', marginLeft: '6px' }}>(You)</span>}
              </div>
              <span style={{ fontWeight: 'bold', fontSize: '0.9rem', color: player.is_ready ? '#22c55e' : '#ef4444' }}>
                {player.is_ready ? '✅ Ready' : '❌ Not Ready'}
              </span>
            </li>
          ))}
        </ul>

        {!isHost && (
          <button
            onClick={toggleReady}
            style={{ width: '100%', padding: '14px', backgroundColor: '#2563eb', color: '#fff', border: 'none', borderRadius: '8px', fontSize: '1rem', fontWeight: 'bold', cursor: 'pointer' }}
          >
            {players.find((p) => p.id === currentPlayerId)?.is_ready ? '❌ Unready' : '✅ Ready Up'}
          </button>
        )}

        {isHost && (
          <button
            onClick={startGame}
            disabled={loading}
            style={{ width: '100%', padding: '14px', backgroundColor: '#22c55e', color: '#fff', border: 'none', borderRadius: '8px', fontSize: '1.1rem', fontWeight: 'bold', cursor: 'pointer', boxShadow: '0 4px 15px rgba(34,197,94,0.4)' }}
          >
            {loading ? 'Starting Game...' : '🚀 START GAME NOW'}
          </button>
        )}
      </div>
    </div>
  );
}