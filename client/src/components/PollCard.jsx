import React from 'react';

export default function PollCard({ message, currentUserId, onVote }) {
  const { id: messageId, text: question, poll_options: options, votes = [] } = message;
  const totalVotes = votes.length;
  
  const optionVotesCount = (options || []).map((_, idx) =>
    votes.filter((v) => v.option_index === idx).length
  );

  const userVote = votes.find((v) => v.user_id === currentUserId);
  const hasVoted = !!userVote;
  const votedOptionIndex = userVote ? userVote.option_index : -1;

  return (
    <div className="poll-card">
      <div className="poll-header">
        <div className="poll-icon">📊</div>
        <div className="poll-question">{question}</div>
      </div>

      <div className="poll-options-list">
        {(options || []).map((option, idx) => {
          const voteCount = optionVotesCount[idx] || 0;
          const percentage = totalVotes > 0 ? Math.round((voteCount / totalVotes) * 100) : 0;
          const isVotedOption = votedOptionIndex === idx;

          return (
            <button
              key={idx}
              type="button"
              className={`poll-option-row ${isVotedOption ? 'voted' : ''}`}
              onClick={() => onVote && onVote(messageId, idx)}
              style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }}
            >
              <div className="poll-progress-fill" style={{ width: `${percentage}%` }} />
              <div className="poll-option-details">
                <span>{isVotedOption ? '✓ ' : ''}{option}</span>
                <span className="poll-option-votes">{percentage}%</span>
              </div>
            </button>
          );
        })}
      </div>

      <div className="poll-footer">
        <span>{totalVotes} {totalVotes === 1 ? 'vote' : 'votes'}</span>
        {hasVoted && <span className="poll-voted-tag">✓ Voted</span>}
      </div>
    </div>
  );
}
