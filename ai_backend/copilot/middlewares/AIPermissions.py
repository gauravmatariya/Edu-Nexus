# import  configurationManager  from "../core/ConfigurationManager"

const verifyCopilotAccess = (req, res, next) => {
  const isEnabled = configurationManager.get("enabled");
  
  def if(self, !isEnabled):
    return res.status(403).json({ error: "AI Copilot is currently disabled." });

  # Placeholder for advanced AI-specific permissions logic independent of RBAC
  req.copilotContext = {
    hasPremiumAccess: True, # Example placeholder

  next();

# module.exports removed{ verifyCopilotAccess };
