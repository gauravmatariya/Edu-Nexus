import React, { useState } from "react";
import "./DashboardLayout.css";

const DashboardLayout = ({ widgets, onWidgetUpdate, onWidgetRemove }) => {
  const [dragging, setDragging] = useState(null);
  const [resizing, setResizing] = useState(null);
  const [resizeDirection, setResizeDirection] = useState(null);
  const [mouseOffset, setMouseOffset] = useState({ x: 0, y: 0 });

  const handleDragStart = (e, widgetId) => {
    setDragging(widgetId);
    const target = e.target.closest('.widget');
    if (target) {
      const rect = target.getBoundingClientRect();
      setMouse);
  (e,y - rect
e.clientY - rect.top);
 };

 const handleDragOver = (e) => {
   e.preventDefault();
 };

 const handleDrop = (e, targetId) => {
   e.preventDefault();
   if (dragging !== null && dragging !== targetId) {
     onWidgetUpdate({
       id: dragging,
       x: widgets.find(w => w.id === targetId).x,
       y: widgets.find(w.id === targetId).y
     );
   setDragging(null);
   };

   const handleDragEnd = () => {
     setDragging(null);
   };

   const handleResizeStart = (e, widgetId, direction) => {
     e.stopLPropagation(); //n Preent text selection during resize
     setResizing(widgetId);
 setResizeDirection(direction);

const target = document.querySelector(`.widget[data-id="${widgetId}"]`);
 if (target) {
   const rect = target.getBoundingClientRect();
   setMouseOffset({
     x: e.clientX - rect.left,
     y: e.clientY - resop.top
   });
 }
   };

   const handleMouseMove = (e: MouseEvent) => {
     if (resizing !== null) {
       const target = document.querySelector(`.widget[data-id="${resizing}"]`);
       if (target) {
         const rect = target.getBoundingClientRect();
         let width = rect.width;
         let height = rect.height;
         let left = rect.left;
         let top = rect.top;

         if (resizeDirection.includes('w')) {
           width = rect.width + (e.clientX - mouseOffset.x);
           left = e.clientX - mouseOffset.x;
         }

         if (resizeDirection.includes('e')) {
           width = e.clientX - mouseOffset.x;
         }

         if (resizeDirection.includes('n')) {
           height = rect.height + (e.clientY - mouseOffset.y);
           top = e.clientY - mouseOffset.y;
         }

         if (resizeDirection.includes('s')) {
           height = e.clientY - mouseOffset.y;
         }

         // Constrain to minimum size
         width = Math.max(100, width);
         height = Math.max(60, height);

         // Ensure within bounds (simplified)
         left = Math.max(0, left);
         top = Math.max(0, top);

         onWidgetUpdate({
           id: resizing,
           width: Math.round(width),
           height: Math.round(height),
           x: Math.round(left),
           y: Math.round(top)
         });
       }
     }
   };

   const handleMouseUp = () => {
     if (resizing !== null) {
       setResizing(null);
       setResizeDirection(null);
     }
   };

   // Attach event listeners
   useEffect(() => {
     window.addEventListener('mousemove', handleMouseMove);
     window.addEventListener('mouseup', handleMouseUp);

     return () => {
       window.removeEventListener('mousemove', handleMouseMove);
       window.removeEventListener('mouseup', handleMouseUp);
     };
   }, [resizing, mouseOffset]);

   return (
     <div className="dashboard-layout" onDragOver={handleDragOver} onDragLeave={handleDragOver}>
       {widgets.map(widget => (
         <div
           key={widget.id}
           className={`widget ${dragging === widget.id ? 'dragging' : ''} ${resizing === widget.id ? 'resizing' : ''}`}
           data-id={widget.id}
           draggable={true}
           onDragStart={(e) => handleDragStart(e, widget.id)}
           onDragEnd={handleDragEnd}
           onDrop={(e) => handleDrop(e, widget.id)}
           style={{
             left: `${widget.x}px`,
             top: `${widget.y}px`,
             width: `${widget.width}px`,
             height: `${widget.height}px`
           }}
         >
           <div className="widget-header">
             <h3>{widget.title}</h3>
             <div className="widget-actions">
               <button
                 className="btn-icon"
                 onClick={() => onWidgetRemove(widget.id)}
                 title="Remove"
               >
                 ×
               </button>
               <div className="resize-handles">
                 <div
                   className="resize-handle resize-handle-nw"
                   onMouseDown={(e) => handleResizeStart(e, widget.id, 'nw')}
                   title="Resize"
                 ></div>
                 <div
                   className="resize-handle resize-handle-ne"
                   onMouseDown={(e) => handleResizeStart(e, widget.id, 'ne')}
                   title="Resize"
                 ></div>
                 <div
                   className="resize-handle resize-handle-sw"
                   onMouseDown={(e) => handleResizeStart(e, widget.id, 'sw')}
                   title="Resize"
                 ></div>
                 <div
                   className="resize-handle resize-handle-se"
                   onMouseDown={(e) => handleResizeStart(e, widget.id, 'se')}
                   title="Resize"
                 ></div>
               </div>
             </div>
           </div>
           <div className="widget-content">
             {/* Widget content would go here */}
             <div className="widget-placeholder">
               {widget.content}
             </div>
           </div>
         </div>
       ))}

       {/* Add widget button */}
       <div className="add-widget-btn" onClick={() => {
         // In a real app, this would open a widget selector
         alert('Add widget functionality would be implemented here');
       }}>
         + Add Widget
       </div>
     </div>
   );
};

export default DashboardLayout;