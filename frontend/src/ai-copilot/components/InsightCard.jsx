import React, { memo } from "react";
import { MessageCard } from "./MessageCard";

export const InsightCard = memo(function InsightCard({ title = "Insight", description, footer }) {
  return <MessageCard title={title} description={description} footer={footer} />;
});

export default InsightCard;
