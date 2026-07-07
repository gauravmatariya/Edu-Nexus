import React, { memo } from "react";
import { MessageCard } from "./MessageCard";

export const RecommendationCard = memo(function RecommendationCard({ title = "Recommendation", description, footer }) {
  return <MessageCard title={title} description={description} footer={footer} />;
});

export default RecommendationCard;
