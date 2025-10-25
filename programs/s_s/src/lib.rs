#![allow(unexpected_cfgs)]
#![allow(deprecated)]
use anchor_lang::prelude::*;
use anchor_lang::solana_program::pubkey::Pubkey;

// Ephemeral Rollups SDK imports
use ephemeral_rollups_sdk::anchor::{delegate, ephemeral};
use ephemeral_rollups_sdk::cpi::DelegateConfig;
use ephemeral_rollups_sdk::ephem::{commit_accounts, commit_and_undelegate_accounts};

declare_id!("D75t4EhEzuvJP4hvW85kWTPfRWpgLDqZDoF5uSLC7Gyn");

#[ephemeral]
#[program]
pub mod super_stack {
    use super::*;

    /// Initialize a new game session and delegate it
    pub fn start_game(ctx: Context<StartGame>) -> Result<()> {
        let session = &mut ctx.accounts.session;
        let clock = Clock::get()?;
        
        session.player = ctx.accounts.player.key();
        session.blocks_placed = 0;
        session.is_active = true;
        session.started_at = clock.unix_timestamp;
        session.ended_at = None;
        session.bump = ctx.bumps.session;

        msg!("Super Stack game started for player: {}", session.player);
        msg!("Start stacking blocks to build your tower!");

        emit!(GameStarted {
            player: session.player,
            timestamp: session.started_at,
        });

        Ok(())
    }

    /// Delegate the session PDA to an ER validator
    pub fn delegate_game_session(ctx: Context<DelegateGameSession>) -> Result<()> {
        let session = &ctx.accounts.session;
        require!(session.is_active, ErrorCode::SessionNotActive);

        ctx.accounts.delegate_session(
            &ctx.accounts.payer,
            &[SESSION_SEED, session.player.as_ref()],
            DelegateConfig {
                commit_frequency_ms: 30_000, // 30 seconds
                validator: Some(
                    "MAS1Dt9qreoRMQ14YQuhg8UTZMMzDdKhmkZMECCzk57"
                        .parse::<Pubkey>()
                        .unwrap(),
                ),
                ..Default::default()
            },
        )?;

        msg!("Game session delegated to Ephemeral Rollup validator");
        Ok(())
    }

    /// Place a block - core gameplay action
    /// Each block adds 1 to the score
    pub fn place_block(ctx: Context<PlaceBlock>) -> Result<()> {
        let session = &mut ctx.accounts.session;
        require!(session.is_active, ErrorCode::SessionNotActive);

        session.blocks_placed = session.blocks_placed.saturating_add(1);

        msg!(
            "Block #{} placed by player: {}",
            session.blocks_placed,
            session.player
        );

        emit!(BlockPlaced {
            player: session.player,
            block_number: session.blocks_placed,
        });

        Ok(())
    }

    /// Periodic checkpoint during gameplay
    pub fn checkpoint_game(ctx: Context<CheckpointGame>) -> Result<()> {
        let session = &ctx.accounts.session;
        require!(session.is_active, ErrorCode::SessionNotActive);

        commit_accounts(
            &ctx.accounts.magic_context,
            vec![&session.to_account_info()],
            &ctx.accounts.magic_program,
            &ctx.accounts.payer.to_account_info(),
        )?;

        msg!(
            "Checkpoint: Player {} | Blocks: {} | Status: {}",
            session.player,
            session.blocks_placed,
            if session.is_active { "Active" } else { "Ended" }
        );

        emit!(GameCheckpoint {
            player: session.player,
            blocks_placed: session.blocks_placed,
        });

        Ok(())
    }

    /// End game, undelegate, commit, update leaderboard, and close session
    pub fn end_game(ctx: Context<EndGame>) -> Result<()> {
        let session = &mut ctx.accounts.session;
        let leaderboard = &mut ctx.accounts.leaderboard;
        let session_info = session.to_account_info();
        let clock = Clock::get()?;
        
        require!(session.is_active, ErrorCode::SessionNotActive);

        session.is_active = false;
        session.ended_at = Some(clock.unix_timestamp);

        let duration = session.ended_at.unwrap_or(clock.unix_timestamp) - session.started_at;
        let final_score = session.blocks_placed;

        // Update top 5 leaderboard
        let mut updated = false;
        for i in 0..5 {
            if final_score > leaderboard.top_scores[i] {
                // Shift lower scores down
                for j in (i + 1..5).rev() {
                    leaderboard.top_scores[j] = leaderboard.top_scores[j - 1];
                    leaderboard.top_players[j] = leaderboard.top_players[j - 1];
                }
                
                // Insert new score
                leaderboard.top_scores[i] = final_score;
                leaderboard.top_players[i] = session.player;
                updated = true;
                
                msg!("🎉 NEW TOP {} SCORE! 🎉", i + 1);
                break;
            }
        }

        leaderboard.total_games_played = leaderboard.total_games_played.saturating_add(1);
        leaderboard.last_updated = clock.unix_timestamp;

        msg!("Game ended for player: {}", session.player);
        msg!("Final Score: {} blocks", final_score);
        msg!("Duration: {} seconds", duration);
        
        if updated {
            msg!("Player made it to the TOP 5!");
        }

        // Undelegate and commit final state
        commit_and_undelegate_accounts(
            &ctx.accounts.payer,
            vec![&session_info],
            &ctx.accounts.magic_context,
            &ctx.accounts.magic_program,
        )?;

        msg!("Session successfully undelegated and committed");

        emit!(GameEnded {
            player: session.player,
            final_score,
            duration,
            made_leaderboard: updated,
        });

        // Close the session account and return lamports to player
        let session_lamports = session_info.lamports();
        **session_info.try_borrow_mut_lamports()? = 0;
        **ctx.accounts.player.to_account_info().try_borrow_mut_lamports()? = ctx
            .accounts
            .player
            .to_account_info()
            .lamports()
            .checked_add(session_lamports)
            .unwrap();

        msg!("Session account closed, lamports returned to player");

        Ok(())
    }

    /// Initialize the global leaderboard (call once)
    pub fn initialize_leaderboard(ctx: Context<InitializeLeaderboard>) -> Result<()> {
        let leaderboard = &mut ctx.accounts.leaderboard;
        
        leaderboard.top_scores = [0; 5];
        leaderboard.top_players = [Pubkey::default(); 5];
        leaderboard.total_games_played = 0;
        leaderboard.last_updated = Clock::get()?.unix_timestamp;
        leaderboard.bump = ctx.bumps.leaderboard;

        msg!("Super Stack leaderboard initialized!");

        Ok(())
    }

    /// View-only: Get current game state
    pub fn get_game_state(ctx: Context<GetGameState>) -> Result<GameStateData> {
        let session = &ctx.accounts.session;
        Ok(GameStateData {
            player: session.player,
            blocks_placed: session.blocks_placed,
            is_active: session.is_active,
            started_at: session.started_at,
            ended_at: session.ended_at,
        })
    }

    /// View-only: Get leaderboard data
    pub fn get_leaderboard(ctx: Context<GetLeaderboard>) -> Result<LeaderboardData> {
        let leaderboard = &ctx.accounts.leaderboard;
        Ok(LeaderboardData {
            top_scores: leaderboard.top_scores,
            top_players: leaderboard.top_players,
            total_games_played: leaderboard.total_games_played,
            last_updated: leaderboard.last_updated,
        })
    }
}

// =================== Constants ===================

pub const SESSION_SEED: &[u8] = b"game_session";
pub const LEADERBOARD_SEED: &[u8] = b"leaderboard";

// =================== Account Types ===================

#[account]
pub struct GameSession {
    pub player: Pubkey,           // 32 bytes
    pub blocks_placed: u32,       // 4 bytes (this is the score)
    pub is_active: bool,          // 1 byte
    pub started_at: i64,          // 8 bytes
    pub ended_at: Option<i64>,    // 9 bytes (1 + 8)
    pub bump: u8,                 // 1 byte
}

impl GameSession {
    pub const LEN: usize = 8 + 32 + 4 + 1 + 8 + 9 + 1; // 63 bytes
}

#[account]
pub struct Leaderboard {
    pub top_scores: [u32; 5],           // 20 bytes (5 * 4)
    pub top_players: [Pubkey; 5],       // 160 bytes (5 * 32)
    pub total_games_played: u64,        // 8 bytes
    pub last_updated: i64,              // 8 bytes
    pub bump: u8,                       // 1 byte
}

impl Leaderboard {
    pub const LEN: usize = 8 + 20 + 160 + 8 + 8 + 1; // 205 bytes
}

// =================== Account Contexts ===================

#[derive(Accounts)]
pub struct StartGame<'info> {
    #[account(
        init,
        payer = payer,
        space = GameSession::LEN,
        seeds = [SESSION_SEED, player.key().as_ref()],
        bump
    )]
    pub session: Account<'info, GameSession>,

    pub player: Signer<'info>,

    #[account(mut)]
    pub payer: Signer<'info>,
    
    pub system_program: Program<'info, System>,
}

#[delegate]
#[derive(Accounts)]
pub struct DelegateGameSession<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,

    #[account(
        mut,
        del, // Marks this as the delegatable PDA
        seeds = [SESSION_SEED, session.player.as_ref()],
        bump = session.bump
    )]
    pub session: Account<'info, GameSession>,
}

#[derive(Accounts)]
pub struct PlaceBlock<'info> {
    #[account(
        mut,
        seeds = [SESSION_SEED, session.player.as_ref()],
        bump = session.bump,
        has_one = player
    )]
    pub session: Account<'info, GameSession>,

    pub player: Signer<'info>,
}

#[derive(Accounts)]
pub struct CheckpointGame<'info> {
    #[account(
        mut,
        seeds = [SESSION_SEED, session.player.as_ref()],
        bump = session.bump
    )]
    pub session: Account<'info, GameSession>,

    /// CHECK: Magic context account required by Ephemeral Rollups SDK
    #[account(mut)]
    pub magic_context: AccountInfo<'info>,

    /// CHECK: Ephemeral Rollups validator program account
    pub magic_program: AccountInfo<'info>,

    #[account(mut)]
    pub payer: Signer<'info>,
}

#[derive(Accounts)]
pub struct EndGame<'info> {
    #[account(
        mut,
        seeds = [SESSION_SEED, session.player.as_ref()],
        bump = session.bump,
        has_one = player,
        close = player // Close account and return rent to player
    )]
    pub session: Account<'info, GameSession>,

    #[account(
        mut,
        seeds = [LEADERBOARD_SEED],
        bump = leaderboard.bump
    )]
    pub leaderboard: Account<'info, Leaderboard>,

    #[account(mut)]
    pub player: Signer<'info>,

    /// CHECK: Magic context account required by Ephemeral Rollups SDK
    #[account(mut)]
    pub magic_context: AccountInfo<'info>,

    /// CHECK: Ephemeral Rollups validator program account
    pub magic_program: AccountInfo<'info>,

    #[account(mut)]
    pub payer: Signer<'info>,
}

#[derive(Accounts)]
pub struct InitializeLeaderboard<'info> {
    #[account(
        init,
        payer = payer,
        space = Leaderboard::LEN,
        seeds = [LEADERBOARD_SEED],
        bump
    )]
    pub leaderboard: Account<'info, Leaderboard>,

    #[account(mut)]
    pub payer: Signer<'info>,
    
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct GetGameState<'info> {
    #[account(
        seeds = [SESSION_SEED, session.player.as_ref()],
        bump = session.bump
    )]
    pub session: Account<'info, GameSession>,
}

#[derive(Accounts)]
pub struct GetLeaderboard<'info> {
    #[account(
        seeds = [LEADERBOARD_SEED],
        bump = leaderboard.bump
    )]
    pub leaderboard: Account<'info, Leaderboard>,
}

// =================== Return Types ===================

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct GameStateData {
    pub player: Pubkey,
    pub blocks_placed: u32,
    pub is_active: bool,
    pub started_at: i64,
    pub ended_at: Option<i64>,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct LeaderboardData {
    pub top_scores: [u32; 5],
    pub top_players: [Pubkey; 5],
    pub total_games_played: u64,
    pub last_updated: i64,
}

// =================== Errors ===================

#[error_code]
pub enum ErrorCode {
    #[msg("Session is not active")]
    SessionNotActive,

    #[msg("Session already ended")]
    SessionAlreadyEnded,
}

// =================== Events ===================

#[event]
pub struct GameStarted {
    pub player: Pubkey,
    pub timestamp: i64,
}

#[event]
pub struct BlockPlaced {
    pub player: Pubkey,
    pub block_number: u32,
}

#[event]
pub struct GameCheckpoint {
    pub player: Pubkey,
    pub blocks_placed: u32,
}

#[event]
pub struct GameEnded {
    pub player: Pubkey,
    pub final_score: u32,
    pub duration: i64,
    pub made_leaderboard: bool,
}